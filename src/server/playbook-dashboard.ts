// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { readDraft } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import type { AiRoutes } from "../lib/ai-policy.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import { summarisePlaybook, type Agreement, type AgreementReview, type DashboardBook,
  type PlaybookDashboardData, type RecordTarget } from "../lib/playbook-dashboard.ts"
import { listProjectPlaybooks, selectedPlaybooks } from "./agent-playbooks.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { readOrganisation, validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"
import { modelConnection } from "./model-catalogue.ts"
import { readPlaybookRecords } from "./playbook-records.ts"

function describe({ id, name, version, role, criteria, goal, clientId }: DashboardBook): DashboardBook {
  return { id, name, version, role, criteria, goal, clientId }
}
type Entry = Agreement & { routes: AiRoutes | null; drafting: boolean }

async function editable(client: PoolClient, scope: OrganisationScope, target?: RecordTarget) {
  const result = await client.query<Entry>(`
    SELECT c.project_id AS "projectId", c.contract_id AS "contractId", c.head_revision AS revision,
      c.title, p.name AS project, ARRAY(
        SELECT client_id FROM crossclause.project_client pc
        WHERE (pc.organisation_id, pc.project_id) = (c.organisation_id, c.project_id)
      ) AS "clientIds", policy.routes, policy.version IS NOT NULL AS "canCheck",
      coalesce('drafting' = ANY(policy.purposes), false) AND crossclause.can_discuss_contract($1,c.project_id,c.contract_id) AS drafting
    FROM crossclause.project p JOIN crossclause.contract c USING (organisation_id, project_id)
    LEFT JOIN LATERAL crossclause.project_ai_policy($1,c.project_id) policy
      ON 'review' = ANY(policy.purposes) AND policy.fields @> ARRAY['question','document']
      AND policy.provider IN ('openai','compatible')
    WHERE c.organisation_id = $1 AND p.archived_at IS NULL AND crossclause.can_edit_project($1,c.project_id)
      AND ($2::uuid IS NULL OR (c.project_id,c.contract_id) = ($2,$3))
    ORDER BY p.name, c.title, c.contract_id
  `, [scope.organisationId, target?.projectId, target?.contractId])
  return result.rows
}

async function allowed(pool: Pool, scope: OrganisationScope, secret: string) {
  if (!secret || !documentConversationsEnabled() || !validUuid(scope.actorId) || !validUuid(scope.organisationId)) return false
  const member = await readOrganisation(pool, scope)
  return member?.role === "owner" || member?.role === "editor"
}

// Only the summary crosses the page boundary. Evidence and signed decisions
// are retrieved for one agreement after another access check.
export async function readPlaybookDashboard(pool: Pool, scope: OrganisationScope, secret: string): Promise<PlaybookDashboardData | null> {
  if (!await allowed(pool, scope, secret)) return null
  return withOrganisationRead(pool, scope, async client => {
    const rows = await editable(client, scope)
    const agreements = rows.map(({ routes: _, drafting: __, ...agreement }) => agreement)
    const books = new Map<string, DashboardBook>()
    const projects = new Set<string>()
    for (const { projectId, contractId } of agreements) {
      if (projects.has(projectId)) continue
      projects.add(projectId)
      for (const item of await listProjectPlaybooks(client, { ...scope, projectId, contractId }, secret)) {
        books.set(item.id, describe(item))
      }
    }
    const byId = new Map(agreements.map(item => [item.projectId + "/" + item.contractId, item]))
    const records = (await readPlaybookRecords(client, scope, secret)).filter(record => {
      const item = byId.get(record.projectId + "/" + record.contractId)
      const book = books.get(record.playbook.id)
      return item?.canCheck && book?.version === record.playbook.version &&
        (!book.clientId || item.clientIds.includes(book.clientId))
    }).map(summarisePlaybook)
    return { agreements, books: [...books.values()], records }
  }, "snapshot")
}

export async function readAgreementReview(pool: Pool, scope: OrganisationScope, secret: string,
  target: RecordTarget): Promise<AgreementReview | null> {
  if (![target?.contractId, target?.projectId, target?.playbook?.id].every(id => typeof id === "string" && validUuid(id)) ||
    !Number.isInteger(target.playbook.version) || target.playbook.version < 1 || !await allowed(pool, scope, secret)) return null
  const { projectId, contractId, playbook: { id, version } } = target
  const key = { projectId, contractId, playbook: { id, version } }
  return withOrganisationRead(pool, scope, async client => {
    const [row] = await editable(client, scope, key)
    if (!row) return null
    const books = await selectedPlaybooks(client, { ...scope, projectId, contractId }, secret, [key.playbook], false)
    if (!books) return null
    const { drafting, routes, ...agreement } = row
    const route = modelFor("review", routes ?? undefined)
    const repair = drafting ? { route, depth: modelConnection(route)?.choice.reasoning ? depthFor("review", routes ?? undefined) : "auto" as const } : undefined
    const record = row.canCheck ? (await readPlaybookRecords(client, scope, secret, key)).find(r =>
      r.projectId === projectId && r.contractId === contractId && r.playbook.id === id && r.playbook.version === version) : undefined
    if (record?.pending && (!repair || record.pending.request.revision !== row.revision || record.pending.expires <= Date.now())) {
      delete record.pending
    }
    // Resolve the number against the cited revision, including for a stale
    // assessment. Today's number can refer to a completely different clause.
    const links: Record<string, string> = {}
    const revisions = [record?.latest, record?.previous].flatMap(check => check ? [check.revision] : [])
    if (revisions.length) {
      const path = `/workspace/${scope.organisationId}/projects/${projectId}/contracts/${contractId}`
      const sources = await client.query<{ revision: number; draft: string }>(`
        SELECT revision, draft::text AS draft FROM crossclause.contract_revision
        WHERE (organisation_id, project_id, contract_id) = ($1,$2,$3) AND revision = ANY($4::int[])
      `, [scope.organisationId, projectId, contractId, revisions])
      for (const { revision, draft } of sources.rows) {
        for (const [clause, entry] of clauseOutline(readDraft(draft))) {
          links[revision + "/" + entry.number] = contractLink(path, { revision, clause })
        }
      }
    }
    return { book: describe(books[0]), agreement, record: record ?? key, repair, links }
  }, "snapshot")
}
