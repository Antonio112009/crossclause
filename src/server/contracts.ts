// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import { readDraft, type ClauseId, type OrderedDraft } from "../lib/contract.ts"
import { parseGoverningLaw, type GoverningLaw } from "../lib/governing-law.ts"
import { findStarterTemplate, type StarterReference } from "../lib/starter-templates.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export type ContractScope = ProjectScope & { contractId: string }
type ContractSummary = { id: string; title: string }
type Revision = { revision: number; savedAt: Date }
type HistoryEntry = Revision & { authorId: string; restoredFrom: number | null }
type ContractRow = ContractSummary & Revision & {
  draft: unknown
  canEdit: boolean
  starterId: string | null
  starterVersion: number | null
  lawCode: string | null
  lawCustomName: string | null
}

export const contractTitleLimit = 160

export function contractTitle(value: unknown) {
  if (typeof value !== "string") return null
  const title = value.trim()
  return title && title.length <= contractTitleLimit && !title.includes("\0") ? title : null
}

function initialDraft(headings: readonly string[]) {
  const clauses = headings.map(title => {
    const id: ClauseId = `clause-${randomUUID()}`
    return [id, { type: "doc", attrs: { title }, content: [{ type: "paragraph" }] }] as const
  })
  return {
    version: 3,
    order: clauses.map(([id]) => id),
    clauses: Object.fromEntries(clauses),
  }
}

export function listContracts(pool: Pool, scope: ProjectScope): Promise<ContractSummary[]> {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<ContractSummary>(`
      SELECT contract_id AS id, title FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 ORDER BY title, contract_id
    `, [scope.organisationId, scope.projectId])
    return result.rows
  })
}

export function readContract(pool: Pool, scope: ContractScope, revision?: number) {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<ContractRow>(`
      SELECT c.contract_id AS id, c.title, r.revision, r.draft, r.created_at AS "savedAt",
        crossclause.can_edit_project(c.organisation_id, c.project_id) AS "canEdit",
        c.starter_template_id AS "starterId", c.starter_template_version AS "starterVersion",
        r.governing_law_code AS "lawCode", r.governing_law_custom_name AS "lawCustomName"
      FROM crossclause.contract AS c JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id) = (r.organisation_id, r.project_id, r.contract_id)
        AND r.revision = COALESCE($4::integer, c.head_revision)
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.contract_id = $3
    `, [scope.organisationId, scope.projectId, scope.contractId, revision ?? null])
    const row = result.rows[0]
    if (!row) return null
    const { lawCode, lawCustomName, ...contract } = row
    return { ...contract, governingLaw: parseGoverningLaw(lawCode, lawCustomName) ?? null,
      draft: readDraft(JSON.stringify(contract.draft)) }
  })
}

export function readContractUpdate(pool: Pool, scope: ContractScope, after: number) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ revision: number; savedAt: Date | null; draft: unknown; canEdit: boolean }>(`
      SELECT c.head_revision AS revision, r.created_at AS "savedAt", r.draft,
        crossclause.can_edit_project(c.organisation_id, c.project_id) AS "canEdit"
      FROM crossclause.contract AS c LEFT JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id) = (r.organisation_id, r.project_id, r.contract_id)
        AND r.revision = c.head_revision AND r.revision > $4
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.contract_id = $3
    `, [scope.organisationId, scope.projectId, scope.contractId, after])
    const current = rows[0]
    if (!current) return null
    const { revision, savedAt, draft } = current
    return {
      revision, canEdit: current.canEdit,
      update: savedAt ? { revision, savedAt: savedAt.toISOString(), draft: readDraft(JSON.stringify(draft)) } : undefined,
    }
  })
}

export function listContractRevisions(pool: Pool, scope: ContractScope, before?: number) {
  const pageSize = 30
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<HistoryEntry>(`
      SELECT revision, created_at AS "savedAt", created_by AS "authorId", restored_from AS "restoredFrom"
      FROM crossclause.contract_revision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
        AND ($4::integer IS NULL OR revision < $4)
      ORDER BY revision DESC LIMIT $5
    `, [scope.organisationId, scope.projectId, scope.contractId, before ?? null, pageSize + 1])
    const revisions = result.rows.slice(0, pageSize)
    return { revisions, olderThan: result.rows.length > pageSize ? revisions.at(-1)?.revision : undefined }
  })
}

export async function createContract(pool: Pool, scope: ContractScope, value: string,
  starter?: StarterReference, governingLaw: GoverningLaw | null = null): Promise<ContractSummary | null> {
  const title = contractTitle(value)
  if (!title || !validUuid(scope.projectId) || !validUuid(scope.contractId)) throw Error("Invalid contract details")
  const template = findStarterTemplate(starter?.id)
  if (starter && (!template || template.version !== starter.version)) return null
  const law = parseGoverningLaw(governingLaw?.code ?? null, governingLaw?.customName)
  if (law === undefined) return null
  const { organisationId, projectId, contractId, actorId } = scope
  const keys = [organisationId, projectId, contractId, actorId, title, template?.id ?? null, template?.version ?? null]
  const lawValues = [law?.code ?? null, law?.customName ?? null]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<ContractSummary>(`
      INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, created_by, title,
        starter_template_id, starter_template_version)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7
      WHERE crossclause.can_edit_project($1, $2)
      ON CONFLICT (organisation_id, project_id, contract_id) DO NOTHING
      RETURNING contract_id AS id, title
    `, keys)
    if (result.rows[0]) {
      await client.query(`
        INSERT INTO crossclause.contract_revision
          (organisation_id, project_id, contract_id, revision, request_id, created_by, draft,
            governing_law_code, governing_law_custom_name)
        VALUES ($1, $2, $3, 1, $3, $4, $5, $6, $7)
      `, [organisationId, projectId, contractId, actorId, initialDraft(template?.clauses ?? ["Introduction"]), ...lawValues])
      return result.rows[0]
    }

    const previous = await client.query<ContractSummary>(`
      SELECT contract_id AS id, title FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND created_by = $4 AND title = $5
        AND crossclause.can_edit_project(organisation_id, project_id)
        AND starter_template_id IS NOT DISTINCT FROM $6::text AND starter_template_version IS NOT DISTINCT FROM $7::integer
        AND EXISTS (
          SELECT FROM crossclause.contract_revision
          WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = 1
            AND governing_law_code IS NOT DISTINCT FROM $8::text
            AND governing_law_custom_name IS NOT DISTINCT FROM $9::text
        )
    `, [...keys, ...lawValues])
    return previous.rows[0] ?? null
  })
}

export type SaveResult =
  | ({ status: "saved" } & Revision)
  | { status: "conflict"; revision: number; current?: Revision & { draft: OrderedDraft } }
  | { status: "unavailable" }

export async function saveContract(
  pool: Pool,
  scope: ContractScope,
  input: { requestId: string; base: number; draft: OrderedDraft },
  restoredFrom: number | null = null,
): Promise<SaveResult> {
  const { organisationId, projectId, contractId, actorId } = scope
  const { requestId, base } = input
  if (![projectId, contractId, requestId].every(validUuid) || !Number.isInteger(base) || base < 1 || base >= 2147483647) {
    throw Error("Invalid contract revision")
  }
  const draft = { version: 3, ...readDraft(JSON.stringify({ version: 3, ...input.draft })) }
  return withOrganisationWrite(pool, scope, async client => {
    const keys = [organisationId, projectId, contractId]
    const current = await client.query<{ revision: number }>(`
      SELECT head_revision AS revision FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
        AND crossclause.can_edit_project(organisation_id, project_id)
      FOR UPDATE
    `, keys)
    const head = current.rows[0]?.revision
    if (!head) return { status: "unavailable" }

    const replay = await client.query<Revision & { exact: boolean }>(`
      SELECT revision, created_at AS "savedAt",
        (revision = $5 AND created_by = $6 AND draft = $7::jsonb AND restored_from IS NOT DISTINCT FROM $8::integer) AS exact
      FROM crossclause.contract_revision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND request_id = $4
    `, [...keys, requestId, base + 1, actorId, draft, restoredFrom])
    const prior = replay.rows[0]
    if (prior?.exact) return { status: "saved", revision: prior.revision, savedAt: prior.savedAt }
    if (prior || head !== base) {
      if (restoredFrom !== null) return { status: "conflict", revision: head }
      const { rows } = await client.query<Revision & { draft: unknown }>(`
        SELECT revision, created_at AS "savedAt", draft FROM crossclause.contract_revision
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4
      `, [...keys, head])
      const latest = rows[0]
      return {
        status: "conflict", revision: head,
        current: latest && { ...latest, draft: readDraft(JSON.stringify(latest.draft)) },
      }
    }

    const revision = head + 1
    const saved = await client.query<Revision>(`
      INSERT INTO crossclause.contract_revision
        (organisation_id, project_id, contract_id, revision, request_id, created_by, draft, restored_from,
          governing_law_code, governing_law_custom_name)
      SELECT $1, $2, $3, $4, $5, $6, $7, $8, source.governing_law_code, source.governing_law_custom_name
      FROM crossclause.contract_revision AS source
      WHERE source.organisation_id = $1 AND source.project_id = $2 AND source.contract_id = $3
        AND source.revision = COALESCE($8::integer, $9::integer)
      RETURNING revision, created_at AS "savedAt"
    `, [...keys, revision, requestId, actorId, draft, restoredFrom, base])
    if (saved.rowCount !== 1) throw Error("Contract revision source is unavailable")
    const updated = await client.query(`
      UPDATE crossclause.contract SET head_revision = $4
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
    `, [...keys, revision])
    if (updated.rowCount !== 1) throw Error("Contract revision could not advance")
    return { status: "saved", ...saved.rows[0] }
  })
}
