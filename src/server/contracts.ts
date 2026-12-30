// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { applyVariableValues, draftTextVariables, readTextVariable, type TextVariable } from "../lib/text-variables.ts"
import { clauseWithParent } from "../lib/clause-hierarchy.ts"
import { isClauseId, readDraft, remapDraftAnchors, type ClauseId, type OrderedDraft } from "../lib/contract.ts"
import { parseDraftingBrief, type DraftingBrief, type DraftingBriefField } from "../lib/drafting-brief.ts"
import { governingLawName, parseGoverningLaw, type GoverningLaw } from "../lib/governing-law.ts"
import { pinRequiredOutline } from "../lib/project-template-outlines.ts"
import { parseReviewDates, type ReviewDates } from "../lib/review-dates.ts"
import { findStarterTemplate, type StarterReference, type StarterTemplate } from "../lib/starter-templates.ts"
import { recordCompanyChecks } from "./company-experience.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"
import { readRevisionLetterhead, type RevisionLetterhead } from "../lib/letterheads.ts"
import { listProjectLetterheads } from "./letterheads.ts"
import { canSelectCompanyProfile } from "./company-profile.ts"
import { lockAndReadProjectTemplate, type ProjectTemplate } from "./project-templates.ts"
import { scheduleTarget, storeCopiedSchedules } from "./snapshot-schedules.ts"

export type ContractScope = ProjectScope & { contractId: string }
type ContractSummary = { id: string; title: string }
export const contractReviewStatuses = ["draft", "inReview", "approved", "returned"] as const
export type ContractReviewStatus = typeof contractReviewStatuses[number]
type Revision = { revision: number; savedAt: Date }
type HistoryEntry = Revision & { authorId: string; authorName: string; restoredFrom: number | null; undoesRevision: number | null }
type ContractRow = ContractSummary & Revision & {
  draft: unknown
  canEdit: boolean
  canExport: boolean
  starterId: string | null
  starterVersion: number | null
  requiredTemplateFields: DraftingBriefField[]
  lawCode: string | null
  lawCustomName: string | null
  letterhead: RevisionLetterhead | null
  reviewDates: ReviewDates
  draftingBrief: unknown
  companyProfileVersion: number | null
}

export const contractTitleLimit = 160

export function contractTitle(value: unknown) {
  if (typeof value !== "string") return null
  const title = value.trim()
  return title && title.length <= contractTitleLimit && !title.includes("\0") ? title : null
}

function initialDraft(headings: readonly string[], headingDepths?: readonly number[] | null, clauseTexts?: readonly string[]) {
  const ancestors: ClauseId[] = []
  const clauses = headings.map((title, index) => {
    const id: ClauseId = `clause-${randomUUID()}`
    const depth = headingDepths?.[index] ?? 0
    const parent = depth ? ancestors[depth - 1] : null
    ancestors[depth] = id
    const content = (clauseTexts?.[index] ?? "").split("\n").map(line => ({
      type: "paragraph", ...(line && { content: [{ type: "text", text: line }] }),
    }))
    return [id, clauseWithParent({ type: "doc", attrs: { title }, content }, parent)] as const
  })
  return {
    version: 3,
    order: clauses.map(([id]) => id),
    clauses: Object.fromEntries(clauses) as OrderedDraft["clauses"],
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

export function listProjectContractEntries(pool: Pool, scope: ProjectScope, contractId: string | null = null) {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<ContractSummary & {
      folderId: string | null
      revision: number
      reviewStatus: ContractReviewStatus | null
      starterId: string | null
      fromProjectTemplate: boolean
      transactionType: string | null
      partyNames: string[]
      savedAt: Date | null
      savedBy: string | null
    }>(`
      WITH project_access AS MATERIALIZED (
        SELECT crossclause.can_edit_project($1, $2) AS can_edit
      )
      SELECT contract.contract_id AS id, contract.title, contract.starter_template_id AS "starterId",
        contract.folder_id AS "folderId", contract.head_revision AS revision,
        revision.created_at AS "savedAt", revision.author_name AS "savedBy",
        contract.project_template_id IS NOT NULL AS "fromProjectTemplate",
        CASE WHEN project_access.can_edit THEN revision.drafting_brief->>'transactionType' END AS "transactionType",
        CASE WHEN project_access.can_edit THEN array_remove(ARRAY[
          revision.drafting_brief->>'ourParty', revision.drafting_brief->>'otherParty'
        ], NULL) ELSE ARRAY[]::text[] END AS "partyNames",
        CASE WHEN colleague.account_id IS NOT NULL THEN
          coalesce(decision.outcome, CASE WHEN request.revision IS NULL THEN 'draft' ELSE 'inReview' END)
        END AS "reviewStatus"
      FROM crossclause.contract AS contract
      CROSS JOIN project_access
      LEFT JOIN crossclause.contract_revision AS revision
        ON (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision)
          = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      LEFT JOIN crossclause.membership AS colleague ON colleague.organisation_id = contract.organisation_id
        AND colleague.account_id = $3 AND colleague.revoked_at IS NULL
        AND colleague.permission_role IN ('owner', 'editor', 'reviewer')
      LEFT JOIN crossclause.snapshot_review_request AS request
        ON (request.organisation_id, request.project_id, request.contract_id, request.revision)
          = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      LEFT JOIN crossclause.snapshot_review_return AS decision
        ON (decision.organisation_id, decision.project_id, decision.contract_id, decision.revision)
          = (request.organisation_id, request.project_id, request.contract_id, request.revision)
      WHERE contract.organisation_id = $1 AND contract.project_id = $2
      AND ($4::uuid IS NULL OR contract.contract_id = $4)
      ORDER BY contract.title, contract.contract_id
    `, [scope.organisationId, scope.projectId, scope.actorId, contractId])
    return result.rows
  })
}

export function readContract(pool: Pool, scope: ContractScope, revision?: number, { requireEdit = false } = {}) {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<ContractRow>(`
      SELECT c.contract_id AS id, c.title, r.revision, r.draft, r.created_at AS "savedAt",
        crossclause.can_edit_project(c.organisation_id, c.project_id) AS "canEdit",
        crossclause.has_project_editor_grant(c.organisation_id, c.project_id) AS "canExport",
        c.starter_template_id AS "starterId", c.starter_template_version AS "starterVersion",
        coalesce(template.required_fields, ARRAY[]::text[]) AS "requiredTemplateFields",
        r.governing_law_code AS "lawCode", r.governing_law_custom_name AS "lawCustomName", r.letterhead,
        jsonb_build_object('execution', to_char(r.intended_execution_date, 'YYYY-MM-DD'),
          'assessment', to_char(r.assessment_date, 'YYYY-MM-DD')) AS "reviewDates", r.drafting_brief AS "draftingBrief",
        CASE WHEN r.company_profile_version IS NOT NULL AND EXISTS (
          SELECT FROM crossclause.membership AS owner
          WHERE owner.organisation_id = c.organisation_id AND owner.account_id = $6
            AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
        ) THEN r.company_profile_version END AS "companyProfileVersion"
      FROM crossclause.contract AS c JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id) = (r.organisation_id, r.project_id, r.contract_id)
        AND r.revision = COALESCE($4::integer, c.head_revision)
      LEFT JOIN crossclause.project_template AS template
        ON (template.organisation_id, template.project_id, template.template_id, template.version) =
          (c.organisation_id, c.project_id, c.project_template_id, c.project_template_version)
        AND crossclause.can_edit_project(c.organisation_id, c.project_id)
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.contract_id = $3
        AND (NOT $5::boolean OR crossclause.can_edit_project(c.organisation_id, c.project_id))
    `, [scope.organisationId, scope.projectId, scope.contractId, revision ?? null, requireEdit, scope.actorId])
    const row = result.rows[0]
    if (!row) return null
    const { lawCode, lawCustomName, ...contract } = row
    return { ...contract, governingLaw: parseGoverningLaw(lawCode, lawCustomName) ?? null,
      letterhead: readRevisionLetterhead(contract.letterhead),
      draftingBrief: parseDraftingBrief(contract.draftingBrief) ?? {},
      draft: readDraft(JSON.stringify(contract.draft)) }
  })
}

export function readContractUpdate(pool: Pool, scope: ContractScope, after: number) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{
      revision: number; savedAt: Date | null; draft: unknown; canEdit: boolean; canExport: boolean
      lawCode: string | null; lawCustomName: string | null; letterhead: RevisionLetterhead | null; reviewDates: ReviewDates; draftingBrief: unknown
    }>(`
      SELECT c.head_revision AS revision, r.created_at AS "savedAt", r.draft,
        r.governing_law_code AS "lawCode", r.governing_law_custom_name AS "lawCustomName", r.letterhead,
        jsonb_build_object('execution', to_char(r.intended_execution_date, 'YYYY-MM-DD'),
          'assessment', to_char(r.assessment_date, 'YYYY-MM-DD')) AS "reviewDates", r.drafting_brief AS "draftingBrief",
        crossclause.can_edit_project(c.organisation_id, c.project_id) AS "canEdit",
        crossclause.has_project_editor_grant(c.organisation_id, c.project_id) AS "canExport"
      FROM crossclause.contract AS c LEFT JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id) = (r.organisation_id, r.project_id, r.contract_id)
        AND r.revision = c.head_revision AND r.revision > $4
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.contract_id = $3
    `, [scope.organisationId, scope.projectId, scope.contractId, after])
    const current = rows[0]
    if (!current) return null
    const { revision, savedAt, draft, lawCode, lawCustomName } = current
    return {
      revision, canEdit: current.canEdit, canExport: current.canExport,
      update: savedAt ? {
        revision, savedAt: savedAt.toISOString(), draft: readDraft(JSON.stringify(draft)),
        governingLaw: governingLawName(parseGoverningLaw(lawCode, lawCustomName) ?? null),
        letterhead: readRevisionLetterhead(current.letterhead),
        reviewDates: current.reviewDates,
        briefRole: parseDraftingBrief(current.draftingBrief)?.ourRole ?? null,
      } : undefined,
    }
  })
}

export function listContractRevisions(pool: Pool, scope: ContractScope, before?: number) {
  const pageSize = 30
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<HistoryEntry>(`
      SELECT revision, created_at AS "savedAt", created_by AS "authorId", author_name AS "authorName",
        restored_from AS "restoredFrom",
        undoes_revision AS "undoesRevision"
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

  return withOrganisationWrite(pool, scope, client => persistNewContract(client, scope, title, law, {
    starter: template,
  }))
}

function copyUuid(copyId: string, key: string) {
  const hash = createHash("sha256").update(`crossclause-snapshot-copy:${copyId.toLowerCase()}:${key}`).digest()
  // Use RFC 9562 custom UUID version and variant bits for retry-stable anchors.
  hash[6] = (hash[6] & 0x0f) | 0x80
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function snapshotCopyId(requestId: string, destinationProjectId: string) {
  return copyUuid(requestId, `project:${destinationProjectId.toLowerCase()}`)
}

export async function duplicateContractSnapshot(pool: Pool, scope: ContractScope, input: {
  snapshotId: string; copyId: string; title: string; variables?: ReadonlyMap<string, string>; destinationProjectId?: string
  schedules?: readonly string[]
}) {
  const title = contractTitle(input.title)
  const destinationProjectId = input.destinationProjectId ?? scope.projectId
  if (!title || ![scope.projectId, destinationProjectId, scope.contractId, input.snapshotId, input.copyId].every(validUuid) ||
    scope.contractId.toLowerCase() === input.copyId.toLowerCase()) return null
  const schedules = new Map<string, NonNullable<ReturnType<typeof scheduleTarget>>>()
  for (const value of input.schedules ?? []) {
    const target = scheduleTarget(value)
    if (!target || target.contractId === input.copyId.toLowerCase()) return null
    const key = `${target.contractId}:${target.snapshotId}`
    if (schedules.has(key)) return null
    schedules.set(key, target)
  }
  const scheduleKeys = [...schedules.keys()].sort()

  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<Pick<ContractRow, "draft" | "lawCode" | "lawCustomName" | "letterhead">>(`
      SELECT r.draft, r.governing_law_code AS "lawCode", r.governing_law_custom_name AS "lawCustomName", r.letterhead
      FROM crossclause.contract_snapshot AS s JOIN crossclause.contract_revision AS r
        USING (organisation_id, project_id, contract_id, revision)
      WHERE s.organisation_id = $1 AND s.project_id = $2 AND s.contract_id = $3 AND s.snapshot_id = $4
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
        AND crossclause.can_edit_project(s.organisation_id, $5)
    `, [scope.organisationId, scope.projectId, scope.contractId, input.snapshotId, destinationProjectId])
    const source = rows[0]
    if (!source) return null

    const law = parseGoverningLaw(source.lawCode, source.lawCustomName)
    if (law === undefined) throw Error("Invalid snapshot governing law")
    const original = readDraft(JSON.stringify(source.draft))
    const available = draftTextVariables(original)
    const replacements = new Map<string, TextVariable>()
    if (input.variables?.size) {
      for (const [id, value] of input.variables) {
        const field = available.get(id)
        const replacement = field && readTextVariable({ ...field, value })
        if (!replacement) return null
        replacements.set(id, replacement)
      }
    }
    const reviewVariables = [...available.values()]
      .filter(field => (replacements.get(field.id)?.value ?? field.value) === field.value)
      .map(field => field.id)
    const updated = applyVariableValues(original, replacements)
    const draft = { version: 3, ...remapDraftAnchors(updated, id => `clause-${copyUuid(input.copyId, id)}`) }
    const sourceProjectId = destinationProjectId.toLowerCase() === scope.projectId.toLowerCase() ? null : scope.projectId
    const sourceKey = `${scope.contractId.toLowerCase()}:${input.snapshotId.toLowerCase()}`
    const copyKey = sourceProjectId ? `${sourceProjectId.toLowerCase()}:${sourceKey}` : sourceKey
    const requestId = copyUuid(input.copyId, schedules.size ? `${copyKey}:schedules:${scheduleKeys.join(",")}` : copyKey)
    const destination = { ...scope, projectId: destinationProjectId, contractId: input.copyId }
    const copy = await persistNewContract(client, destination, title, law, {
      copy: { requestId, draft, letterhead: readRevisionLetterhead(source.letterhead), sourceProjectId, reviewVariables },
    })
    if (copy && schedules.size) {
      const snapshotId = copyUuid(input.copyId, "schedule-snapshot")
      await storeCopiedSchedules(client, { ...destination, snapshotId }, Array.from(schedules, ([key, target]) => ({
        ...target, linkId: copyUuid(input.copyId, `schedule:${key}`),
      })))
    }
    return copy
  })
}

export function createContractFromProjectTemplate(pool: Pool, scope: ContractScope, value: string,
  source: { id: string; version: number }, governingLaw: GoverningLaw | null) {
  const title = contractTitle(value)
  const law = parseGoverningLaw(governingLaw?.code ?? null, governingLaw?.customName)
  if (!title || law === undefined || ![scope.projectId, scope.contractId, source.id].every(validUuid) ||
    !Number.isInteger(source.version) || source.version < 1 || source.version > 2_147_483_647) return Promise.resolve(null)
  return withOrganisationWrite(pool, scope, async client => {
    const projectTemplate = await lockAndReadProjectTemplate(client, scope, source)
    return projectTemplate ? persistNewContract(client, scope, title, law, { projectTemplate }) : null
  })
}

async function persistNewContract(client: PoolClient, scope: ContractScope, title: string, law: GoverningLaw | null, input: {
  starter?: StarterTemplate
  projectTemplate?: ProjectTemplate
  copy?: { requestId: string; draft: { version: number } & OrderedDraft; letterhead: RevisionLetterhead | null; sourceProjectId: string | null; reviewVariables: string[] }
}): Promise<ContractSummary | null> {
  const { starter, projectTemplate, copy } = input
  const { organisationId, projectId, contractId, actorId } = scope
  const keys = [organisationId, projectId, contractId, actorId, title, starter?.id ?? null, starter?.version ?? null,
    projectTemplate?.id ?? null, projectTemplate?.version ?? null]
  const lawValues = [law?.code ?? null, law?.customName ?? null]
  const requestId = copy?.requestId ?? contractId
  const sourceProjectId = copy?.sourceProjectId ?? null
  const reviewVariables = copy?.reviewVariables ?? []
  const draft = copy?.draft ?? initialDraft(starter?.clauses ?? projectTemplate?.headings ?? ["Introduction"], projectTemplate?.headingDepths, projectTemplate?.clauseTexts)
  const requiredOutline = projectTemplate ? pinRequiredOutline(projectTemplate, draft.order) : null
  const result = await client.query<ContractSummary>(`
    INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, created_by, title,
      starter_template_id, starter_template_version, project_template_id, project_template_version, required_outline)
    SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $12::jsonb
    WHERE crossclause.can_edit_project($1, $2) AND NOT $10::boolean
      AND ($11::uuid IS NULL OR crossclause.can_edit_project($1, $11))
    ON CONFLICT (organisation_id, project_id, contract_id) DO NOTHING
    RETURNING contract_id AS id, title
  `, [...keys, projectTemplate?.withdrawn ?? false, sourceProjectId, requiredOutline])
  if (result.rows[0]) {
    await client.query(`
      INSERT INTO crossclause.contract_revision
        (organisation_id, project_id, contract_id, revision, request_id, created_by, draft,
          governing_law_code, governing_law_custom_name, letterhead, copy_review_variables, drafting_brief)
      VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, $9, $10, $11)
    `, [organisationId, projectId, contractId, requestId, actorId, draft, ...lawValues, copy?.letterhead ?? null,
      reviewVariables, projectTemplate?.draftingDefaults ?? {}])
    await recordCompanyChecks(client, scope, 1, draft)
    return result.rows[0]
  }

  const previous = await client.query<ContractSummary>(`
    SELECT contract_id AS id, title FROM crossclause.contract
    WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND created_by = $4 AND title = $5
      AND crossclause.can_edit_project(organisation_id, project_id)
      AND starter_template_id IS NOT DISTINCT FROM $6::text AND starter_template_version IS NOT DISTINCT FROM $7::integer
      AND project_template_id IS NOT DISTINCT FROM $8::uuid
      AND project_template_version IS NOT DISTINCT FROM $9::integer
      AND ($15::uuid IS NULL OR crossclause.can_edit_project(organisation_id, $15))
      AND EXISTS (
        SELECT FROM crossclause.contract_revision
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = 1 AND request_id = $10
          AND governing_law_code IS NOT DISTINCT FROM $11::text
          AND governing_law_custom_name IS NOT DISTINCT FROM $12::text
          AND ($13::jsonb IS NULL OR draft = $13::jsonb)
          AND letterhead IS NOT DISTINCT FROM $14::jsonb
      )
  `, [...keys, requestId, ...lawValues, copy?.draft ?? null, copy?.letterhead ?? null, sourceProjectId])
  return previous.rows[0] ?? null
}

export type SaveResult =
  | ({ status: "saved" } & Revision)
  | { status: "conflict"; revision: number; current?: Revision & { draft: OrderedDraft; governingLaw: string | null; letterhead: RevisionLetterhead | null; reviewDates: ReviewDates; briefRole: string | null } }
  | { status: "unavailable" }

type SaveInput = { requestId: string; base: number } & (
  { draft: OrderedDraft; editorSessionId?: string } |
  { bankDetails: { version: number; clause: ClauseId }; editorSessionId?: never }
)
type SaveProvenance = { kind: "restore" | "undo"; revision: number } | { kind: "law"; value: GoverningLaw | null } |
  { kind: "letterhead"; value: RevisionLetterhead | null } | { kind: "review-dates"; value: ReviewDates } |
  { kind: "drafting-brief"; value: DraftingBrief } | { kind: "company-profile"; value: number | null } |
  { kind: "proposal-batch" }

export function saveContract(pool: Pool, scope: ContractScope, input: SaveInput, provenance?: SaveProvenance): Promise<SaveResult> {
  return withOrganisationWrite(pool, scope, client => saveContractInTransaction(client, scope, input, provenance))
}

export async function saveContractInTransaction(
  client: PoolClient, scope: ContractScope, input: SaveInput, provenance?: SaveProvenance,
): Promise<SaveResult> {
  const { organisationId, projectId, contractId, actorId } = scope
  const { requestId, base, editorSessionId } = input
  const bankDetails = "bankDetails" in input ? input.bankDetails : null
  const bankValues = [bankDetails?.version ?? null, bankDetails?.clause ?? null]
  const restoredFrom = provenance?.kind === "restore" ? provenance.revision : null
  const undoesRevision = provenance?.kind === "undo" ? provenance.revision : null
  const acceptsProposals = provenance?.kind === "proposal-batch"
  const updatesLaw = provenance?.kind === "law"
  const law = updatesLaw ? provenance.value : null
  const lawValues = [updatesLaw, law?.code ?? null, law?.customName ?? null]
  const updatesLetterhead = provenance?.kind === "letterhead"
  const letterhead = updatesLetterhead ? provenance.value : null
  const presentationValues = [updatesLetterhead, letterhead]
  const updatesReviewDates = provenance?.kind === "review-dates"
  const reviewDates = updatesReviewDates ? provenance.value : null
  const reviewValues = [updatesReviewDates, reviewDates?.execution ?? null, reviewDates?.assessment ?? null]
  const updatesBrief = provenance?.kind === "drafting-brief"
  const briefValues = [updatesBrief, updatesBrief ? provenance.value : null]
  const selectsCompany = provenance?.kind === "company-profile"
  const companyVersion = selectsCompany ? provenance.value : null
  const companyValues = [selectsCompany, companyVersion]
  if (![projectId, contractId, requestId].every(validUuid) || !Number.isInteger(base) || base < 1 || base >= 2147483647 ||
    (editorSessionId !== undefined && (provenance || typeof editorSessionId !== "string" || !validUuid(editorSessionId))) ||
    (bankDetails && (provenance || !isClauseId(bankDetails.clause) || !Number.isInteger(bankDetails.version) ||
      bankDetails.version < 1 || bankDetails.version > 2_147_483_647))) {
    throw Error("Invalid contract revision")
  }
  let draft = "draft" in input ? { version: 3, ...readDraft(JSON.stringify({ version: 3, ...input.draft })) } : null
  const keys = [organisationId, projectId, contractId]
  if (bankDetails) {
    // Bank versions and grants use the same lock, so they cannot change during inclusion.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1, 0))", [organisationId])
  }
  const current = await client.query<{ revision: number }>(`
    SELECT head_revision AS revision FROM crossclause.contract
    WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      AND crossclause.can_edit_project(organisation_id, project_id)
    FOR UPDATE
  `, keys)
  const head = current.rows[0]?.revision
  if (!head || (selectsCompany && !await canSelectCompanyProfile(client, scope, companyVersion))) {
    return { status: "unavailable" }
  }
  if (bankDetails) {
    const permission = await client.query("SELECT WHERE crossclause.can_include_company_bank_details($1)", [organisationId])
    if (!permission.rowCount) return { status: "unavailable" }
  }

  const replay = await client.query<Revision & { exact: boolean }>(`
    SELECT stored.revision, stored.created_at AS "savedAt",
      (stored.revision = $5 AND stored.created_by = $6
        AND ($24::integer IS NOT NULL OR stored.draft = $7::jsonb)
        AND stored.bank_details_version IS NOT DISTINCT FROM $24::integer
        AND stored.bank_details_clause IS NOT DISTINCT FROM $25::text
        AND stored.restored_from IS NOT DISTINCT FROM $8::integer
        AND stored.undoes_revision IS NOT DISTINCT FROM $9::integer
        AND stored.governing_law_code IS NOT DISTINCT FROM
          CASE WHEN $10::boolean THEN $11::text ELSE source.governing_law_code END
        AND stored.governing_law_custom_name IS NOT DISTINCT FROM
          CASE WHEN $10::boolean THEN $12::text ELSE source.governing_law_custom_name END
        AND stored.letterhead IS NOT DISTINCT FROM
          CASE WHEN $14::boolean THEN $15::jsonb ELSE source.letterhead END
        AND stored.intended_execution_date IS NOT DISTINCT FROM
          CASE WHEN $16::boolean THEN $17::date ELSE source.intended_execution_date END
        AND stored.assessment_date IS NOT DISTINCT FROM
          CASE WHEN $16::boolean THEN $18::date ELSE source.assessment_date END
        AND stored.drafting_brief IS NOT DISTINCT FROM
          CASE WHEN $19::boolean THEN $20::jsonb ELSE source.drafting_brief END
        AND stored.editor_session_id IS NOT DISTINCT FROM
          CASE WHEN $7::jsonb IS DISTINCT FROM source.draft THEN $21::uuid END
        AND stored.company_profile_version IS NOT DISTINCT FROM
          CASE WHEN $22::boolean THEN $23::integer ELSE source.company_profile_version END
        AND stored.proposal_batch = $26::boolean) AS exact
    FROM crossclause.contract_revision AS stored JOIN crossclause.contract_revision AS source
      USING (organisation_id, project_id, contract_id)
    WHERE stored.organisation_id = $1 AND stored.project_id = $2 AND stored.contract_id = $3
      AND stored.request_id = $4 AND source.revision = COALESCE($8::integer, $13::integer)
  `, [...keys, requestId, base + 1, actorId, draft, restoredFrom, undoesRevision, ...lawValues, base, ...presentationValues,
    ...reviewValues, ...briefValues, editorSessionId ?? null, ...companyValues, ...bankValues, acceptsProposals])
  const prior = replay.rows[0]
  if (prior?.exact) return { status: "saved", revision: prior.revision, savedAt: prior.savedAt }
  if (prior || head !== base) {
    if (provenance || bankDetails) return { status: "conflict", revision: head }
    const { rows } = await client.query<Revision & Pick<ContractRow, "draft" | "lawCode" | "lawCustomName" | "letterhead" | "reviewDates" | "draftingBrief">>(`
      SELECT revision, created_at AS "savedAt", draft, governing_law_code AS "lawCode",
        governing_law_custom_name AS "lawCustomName", letterhead,
        jsonb_build_object('execution', to_char(intended_execution_date, 'YYYY-MM-DD'),
          'assessment', to_char(assessment_date, 'YYYY-MM-DD')) AS "reviewDates", drafting_brief AS "draftingBrief"
      FROM crossclause.contract_revision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4
    `, [...keys, head])
    const latest = rows[0]
    return {
      status: "conflict", revision: head,
      current: latest && { revision: latest.revision, savedAt: latest.savedAt,
        draft: readDraft(JSON.stringify(latest.draft)),
        governingLaw: governingLawName(parseGoverningLaw(latest.lawCode, latest.lawCustomName) ?? null),
        letterhead: readRevisionLetterhead(latest.letterhead),
        reviewDates: latest.reviewDates,
        briefRole: parseDraftingBrief(latest.draftingBrief)?.ourRole ?? null,
      },
    }
  }

  if (updatesLaw || updatesLetterhead || updatesReviewDates || updatesBrief || selectsCompany) {
    const existing = await client.query<Revision>(`
      SELECT revision, created_at AS "savedAt" FROM crossclause.contract_revision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4
        AND (NOT $5::boolean OR (governing_law_code IS NOT DISTINCT FROM $6::text
          AND governing_law_custom_name IS NOT DISTINCT FROM $7::text))
        AND (NOT $8::boolean OR letterhead IS NOT DISTINCT FROM $9::jsonb)
        AND (NOT $10::boolean OR (intended_execution_date IS NOT DISTINCT FROM $11::date
          AND assessment_date IS NOT DISTINCT FROM $12::date))
        AND (NOT $13::boolean OR drafting_brief IS NOT DISTINCT FROM $14::jsonb)
        AND (NOT $15::boolean OR company_profile_version IS NOT DISTINCT FROM $16::integer)
    `, [...keys, head, ...lawValues, ...presentationValues, ...reviewValues, ...briefValues, ...companyValues])
    if (existing.rows[0]) return { status: "saved", ...existing.rows[0] }
  }

  if (bankDetails) {
    const { rows: [source] } = await client.query<{ version: number; instructions: string; draft: unknown }>(`
      SELECT details.version, details.instructions, revision.draft
      FROM crossclause.contract_revision AS revision
      CROSS JOIN crossclause.read_current_company_bank_details($1) AS details
      WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision) = ($1, $2, $3, $4)
    `, [...keys, base])
    if (source?.version !== bankDetails.version) return { status: "conflict", revision: head }
    const original = readDraft(JSON.stringify(source.draft))
    const clause = original.clauses[bankDetails.clause]
    if (!source.instructions || !clause) return { status: "unavailable" }
    const appended = source.instructions.split("\n").map(line => ({
      type: "paragraph", ...(line && { content: [{ type: "text", text: line }] }),
    }))
    const clauses = { ...original.clauses, [bankDetails.clause]: { ...clause, content: [...(clause.content ?? []), ...appended] } }
    draft = { version: 3, ...readDraft(JSON.stringify({ ...original, version: 3, clauses })) }
  }
  if (!draft) return { status: "unavailable" }

  const revision = head + 1
  const saved = await client.query<Revision>(`
    INSERT INTO crossclause.contract_revision
      (organisation_id, project_id, contract_id, revision, request_id, created_by, draft, restored_from, undoes_revision,
        governing_law_code, governing_law_custom_name, letterhead, intended_execution_date, assessment_date, drafting_brief,
        draft_edited, editor_session_id, editor_clause_id, company_profile_version, bank_details_version, bank_details_clause,
        proposal_batch)
    SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9,
      CASE WHEN $11::boolean THEN $12::text ELSE source.governing_law_code END,
      CASE WHEN $11::boolean THEN $13::text ELSE source.governing_law_custom_name END,
      CASE WHEN $14::boolean THEN $15::jsonb ELSE source.letterhead END,
      CASE WHEN $16::boolean THEN $17::date ELSE source.intended_execution_date END,
      CASE WHEN $16::boolean THEN $18::date ELSE source.assessment_date END,
      CASE WHEN $19::boolean THEN $20::jsonb ELSE source.drafting_brief END,
      $21::boolean AND $7::jsonb IS DISTINCT FROM source.draft,
      CASE WHEN $7::jsonb IS DISTINCT FROM source.draft THEN $22::uuid END,
      CASE WHEN $22::uuid IS NOT NULL AND source.draft->'order' = $7::jsonb->'order' THEN (
        SELECT CASE WHEN count(*) = 1 THEN min(changed.key) END
        FROM (
          SELECT clause.key FROM jsonb_each($7::jsonb->'clauses') AS clause
          WHERE clause.value IS DISTINCT FROM source.draft->'clauses'->clause.key
          LIMIT 2
        ) AS changed
      ) END,
      CASE WHEN $23::boolean THEN $24::integer ELSE source.company_profile_version END, $25, $26, $27::boolean
    FROM crossclause.contract_revision AS source
    WHERE source.organisation_id = $1 AND source.project_id = $2 AND source.contract_id = $3
      AND source.revision = COALESCE($8::integer, $10::integer)
    RETURNING revision, created_at AS "savedAt"
  `, [...keys, revision, requestId, actorId, draft, restoredFrom, undoesRevision, base, ...lawValues, ...presentationValues,
    ...reviewValues, ...briefValues, !provenance || acceptsProposals, editorSessionId ?? null, ...companyValues, ...bankValues,
    acceptsProposals])
  if (saved.rowCount !== 1) throw Error("Contract revision source is unavailable")
  const updated = await client.query(`
    UPDATE crossclause.contract SET head_revision = $4
    WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
  `, [...keys, revision])
  if (updated.rowCount !== 1) throw Error("Contract revision could not advance")
  await recordCompanyChecks(client, scope, revision, draft)
  return { status: "saved", ...saved.rows[0] }
}

export async function changeContractCompanyProfile(pool: Pool, scope: ContractScope, input: {
  requestId: string; base: number; version: number | null
}): Promise<SaveResult> {
  const { base, requestId, version } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 1 || base >= 2_147_483_647 ||
    (version !== null && (!Number.isInteger(version) || version < 1 || version > 2_147_483_647))) {
    return { status: "unavailable" }
  }
  const revision = await readContract(pool, scope, base, { requireEdit: true })
  if (!revision) return { status: "unavailable" }
  return saveContract(pool, scope, { requestId, base, draft: revision.draft }, { kind: "company-profile", value: version })
}

export async function changeContractGoverningLaw(pool: Pool, scope: ContractScope, input: {
  requestId: string; base: number; law: GoverningLaw | null
}): Promise<SaveResult> {
  if (!validUuid(input.requestId) || !Number.isInteger(input.base) || input.base < 1 || input.base >= 2_147_483_647) {
    return { status: "unavailable" }
  }
  const law = parseGoverningLaw(input.law?.code ?? null, input.law?.customName)
  if (law === undefined) return { status: "unavailable" }
  const version = await readContract(pool, scope, input.base)
  if (!version?.canEdit) return { status: "unavailable" }
  return saveContract(pool, scope, { ...input, draft: version.draft }, { kind: "law", value: law })
}

export async function changeContractLetterhead(pool: Pool, scope: ContractScope, input: {
  requestId: string; base: number; selection: { id: string; version: number } | null
}): Promise<SaveResult> {
  const { selection, base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 1 || base >= 2_147_483_647 ||
    (selection && (!validUuid(selection.id) || !Number.isInteger(selection.version) || selection.version < 1 ||
      selection.version > 2_147_483_647))) return { status: "unavailable" }
  const version = await readContract(pool, scope, base)
  if (!version?.canEdit) return { status: "unavailable" }
  const selected = selection ? (await listProjectLetterheads(pool, scope, selection))[0] : null
  if (selected === undefined) return { status: "unavailable" }
  return saveContract(pool, scope, { ...input, draft: version.draft }, {
    kind: "letterhead", value: readRevisionLetterhead(selected),
  })
}

export async function changeContractReviewDates(pool: Pool, scope: ContractScope, input: {
  requestId: string; base: number; dates: ReviewDates
}): Promise<SaveResult> {
  const { base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 1 || base >= 2_147_483_647) return { status: "unavailable" }
  const dates = parseReviewDates(input.dates.execution, input.dates.assessment)
  if (!dates) return { status: "unavailable" }
  const version = await readContract(pool, scope, base)
  if (!version?.canEdit) return { status: "unavailable" }
  return saveContract(pool, scope, { ...input, draft: version.draft }, { kind: "review-dates", value: dates })
}

export async function changeContractDraftingBrief(pool: Pool, scope: ContractScope, input: {
  requestId: string; base: number; brief: DraftingBrief
}): Promise<SaveResult> {
  const { base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 1 || base >= 2_147_483_647) return { status: "unavailable" }
  const brief = parseDraftingBrief(input.brief)
  if (!brief) return { status: "unavailable" }
  const version = await readContract(pool, scope, base)
  if (!version?.canEdit) return { status: "unavailable" }
  return saveContract(pool, scope, { ...input, draft: version.draft }, { kind: "drafting-brief", value: brief })
}
