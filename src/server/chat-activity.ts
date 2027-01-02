// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { ActivityRequest, ActivityResult, ChatRecordRequest, QuestionResult } from "../lib/chat-activity.ts"
import type { DraftingGuidance } from "../lib/drafting-questions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { readOpenDraftingQuestions } from "./open-drafting-questions.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"

function version(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
}

export function isChatRecordRequest(input: Record<string, unknown>): input is ChatRecordRequest {
  const count = Object.keys(input).length
  return typeof input.conversation === "string" && validUuid(input.conversation) && version(input.revision) &&
    (count === 2 || (count === 4 && typeof input.id === "string" && validUuid(input.id) && version(input.version)))
}

export function isActivityRequest(input: Record<string, unknown>): input is ActivityRequest {
  return Object.keys(input).length === 3 && typeof input.conversation === "string" && validUuid(input.conversation) &&
    (input.scope === "project" || input.scope === "organisation") && version(input.revision)
}

type ActivityRow = Omit<ActivityResult["items"][number], "savedAt"> & { name: string; savedAt: Date }

const anchor = `
  SELECT s.organisation_id, s.project_id, CASE WHEN $7::boolean THEN p.name ELSE o.name END AS name
  FROM crossclause.document_conversation AS s
  JOIN crossclause.contract AS c USING (organisation_id, project_id, contract_id)
  JOIN crossclause.project AS p USING (organisation_id, project_id)
  JOIN crossclause.organisation AS o USING (organisation_id)
  WHERE (s.organisation_id, s.project_id, s.contract_id, s.actor_id, s.conversation_id, c.head_revision)
    = ($1, $2, $3, $4, $5, $6)
    AND crossclause.can_edit_project(s.organisation_id, s.project_id)
`

function anchorValues(scope: ContractScope, input: ActivityRequest) {
  return [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, input.conversation, input.revision,
    input.scope === "project"]
}

export async function readChatScope(client: PoolClient, scope: ContractScope, input: ActivityRequest) {
  const { rows: [source] } = await client.query<{ name: string }>(anchor, anchorValues(scope, input))
  return source
}

export async function chatQuestions(pool: Pool, scope: ContractScope, input: ActivityRequest,
  label: (question: DraftingGuidance["questions"][number]) => string): Promise<QuestionResult | null> {
  if (!documentConversationsEnabled() || !isActivityRequest(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    const source = await readChatScope(client, scope, input)
    if (!source) return null
    const drafts = await readOpenDraftingQuestions(client, scope, "workspace", input.scope === "project" ? scope.projectId : undefined)
    if (!drafts) return null
    return {
      name: source.name, scope: input.scope,
      drafts: drafts.map(({ projectId, project, contractId, title, questions }) => ({
        projectId, project, contractId, title,
        questions: questions.map(item => ({ id: item.id, label: label(item), needsReview: item.needsReview })),
      })),
    }
  }, "snapshot")
}

export async function chatActivity(pool: Pool, scope: ContractScope, input: ActivityRequest): Promise<ActivityResult | null> {
  if (!documentConversationsEnabled() || !isActivityRequest(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ActivityRow>(`
      WITH anchor AS (${anchor})
      SELECT anchor.name, p.name AS project, p.project_id AS "projectId", c.contract_id AS "contractId",
        c.title, r.revision, r.author_name AS author, r.created_at AS "savedAt",
        r.restored_from AS "restoredFrom", r.undoes_revision AS "undoesRevision"
      FROM anchor JOIN crossclause.project AS p ON p.organisation_id = anchor.organisation_id
      JOIN crossclause.contract AS c ON (c.organisation_id, c.project_id) = (p.organisation_id, p.project_id)
      JOIN crossclause.contract_revision AS r ON (r.organisation_id, r.project_id, r.contract_id, r.revision)
        = (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
      WHERE (NOT $7 OR p.project_id = anchor.project_id)
        AND crossclause.can_edit_project(p.organisation_id, p.project_id)
      ORDER BY r.created_at DESC, c.project_id, c.contract_id
      LIMIT 6
    `, anchorValues(scope, input))
    if (!rows.length) return null
    return { scope: input.scope, name: rows[0].name,
      items: rows.map(({ name, savedAt, ...item }) => ({ ...item, savedAt: savedAt.toISOString() })) }
  })
}
