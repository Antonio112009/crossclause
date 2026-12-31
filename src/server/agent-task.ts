// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import type { StepLease } from "./background-admission.ts"
import { needsTaskContext, type TaskMetadata, type TaskRequest, type TaskResponse } from "../lib/agent-task.ts"
import { previewClauseProposalEdits, type OrderedDraft } from "../lib/contract.ts"
import type { ContractReview, ReviewDecisionResult } from "../lib/contract-review.ts"
import { reasoningDepths, type ModelQuestion, type ModelUsage } from "../lib/model-chat.ts"
import { exact } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { modelCatalogue } from "./model-catalogue.ts"
import { runModelQuestion, type TaskContext } from "./model-chat.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"
import { currentReviewDraft, decideReviewFinding, loadReviewDecisions, validReviewGroups } from "./review-decisions.ts"

const lifetime = 300_000
const identifier = (id: unknown) => typeof id === "string" && validUuid(id)
const baseKeys = ["conversation", "revision", "locale", "action"]
const recheck = {
  "en-GB": "Recheck the entire saved agreement for contradictory terms and related risks after the changes.",
  ru: "Перепроверь весь сохранённый договор на противоречия и связанные риски после внесённых изменений.",
}

function validRequest(input: TaskRequest) {
  if (!input || !identifier(input.conversation) || !Number.isInteger(input.revision) ||
      input.revision < 1 || input.revision > 2_147_483_647 || !["en-GB", "ru"].includes(input.locale)) return false
  if (input.action === "repair") return exact(input, [...baseKeys, "goal", "route", "depth"]) &&
    typeof input.goal === "string" && !!input.goal.trim() && input.goal.length <= 6000 &&
    !input.goal.includes("\0") && !needsTaskContext(input.goal) &&
    typeof input.route === "string" && !!input.route && input.route.length <= 80 && reasoningDepths.includes(input.depth)
  return (input.action === "apply" || input.action === "recheck") && exact(input, [...baseKeys, "turn", "finding"]) &&
    identifier(input.turn) && identifier(input.finding)
}

type Source = {
  revision: number
  draft: string
  review: ContractReview
  usage: ModelUsage
  checked: boolean
}

async function prepare(client: PoolClient, scope: ContractScope, input: TaskRequest) {
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
  const { rows: [thread] } = await client.query<{ created: string; opened: string; head: number }>(`
    SELECT extract(epoch FROM c.created_at)::text AS created,
      extract(epoch FROM chat.created_at)::text AS opened, c.head_revision AS head
    FROM crossclause.contract c JOIN crossclause.document_conversation chat
      USING (organisation_id, project_id, contract_id)
    WHERE (chat.organisation_id, chat.project_id, chat.contract_id, actor_id, conversation_id) = ($1, $2, $3, $4, $5)
      AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
  `, [...keys, input.conversation])
  if (!thread) return "denied"
  if (input.revision !== thread.head) return "stale"
  if (input.action === "repair") return {
    ...thread, metadata: { kind: "repair" } as TaskMetadata, route: input.route, depth: input.depth,
    priorPence: 0, projected: undefined,
  }

  // Rebuild the complete set from the private review and the accepted decision
  // ledger. Never take proposed wording or the original charge from the caller.
  const { rows: [source] } = await client.query<Source>(`
    SELECT t.revision, r.draft::text AS draft, t.contract_review AS review, t.model_usage AS usage,
      EXISTS (SELECT FROM crossclause.document_conversation_turn x
        WHERE (x.organisation_id, x.project_id, x.contract_id, x.actor_id, x.conversation_id, x.revision)
          = ($1, $2, $3, $4, $5, $7)
          AND x.contract_review->'task'->>'kind' = 'recheck'
          AND x.contract_review->'task'->>'turn' = t.request_id::text
          AND x.contract_review->'task'->>'finding' = $8) AS checked
    FROM crossclause.document_conversation_turn t
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id, revision)
    WHERE (t.organisation_id, t.project_id, t.contract_id, t.actor_id, t.conversation_id, t.request_id)
      = ($1, $2, $3, $4, $5, $6)
      AND t.contract_review IS NOT NULL AND t.model_usage IS NOT NULL
  `, [...keys, input.conversation, input.turn, input.revision, input.finding])
  if (!source || source.review.attack || source.review.task?.kind === "recheck" ||
      !validReviewGroups(source.review, source.revision)) return "denied"
  const finding = source.review.findings.find(item => item.id === input.finding)
  const { model, route, depth, pence } = source.usage
  if (!finding?.edits.length || !Number.isSafeInteger(pence) || pence < 0 || !route || !reasoningDepths.includes(depth)) return "invalid"
  const decisions = await loadReviewDecisions(client, scope, [source])
  const prior = decisions.get(finding.id)?.edits[0]
  let projected: OrderedDraft | undefined
  if (input.action === "apply") {
    if (prior || source.revision > input.revision || input.revision === 2_147_483_647) return "stale"
    const current = await currentReviewDraft(client, keys, { ...source, head: thread.head, model }, finding, decisions)
    if (!current) return "stale"
    const preview = previewClauseProposalEdits(current, finding.edits.map((edit, i) =>
      ({ ...edit, number: i + 1, baseClause: current.clauses[edit.clause] })))
    if (preview.status !== "ready") return "stale"
    projected = preview.draft
  } else {
    if (prior?.status !== "accepted" || prior.appliedRevision !== input.revision) return "stale"
    if (source.checked) return "duplicate"
  }
  const metadata: TaskMetadata = { kind: "recheck", turn: input.turn.toLowerCase(), finding: finding.id, revision: source.revision }
  return { ...thread, metadata, route, depth, priorPence: pence, projected }
}

export async function runAgentTask(pool: Pool, scope: ContractScope, secret: string, input: TaskRequest,
  approval?: string, execution?: "validate" | StepLease): Promise<TaskResponse> {
  if (!documentConversationsEnabled() || !secret ||
      ![scope.organisationId, scope.projectId, scope.contractId, scope.actorId].every(identifier)) return { status: "denied" }
  if (!validRequest(input) || (execution && input.action === "apply")) return { status: "invalid" }
  if (approval !== undefined && (typeof approval !== "string" || !/^[\da-f-]{36}\.\d{13}\.[\w-]{43}$/u.test(approval))) {
    return { status: "expired" }
  }
  // Every acceptance of this finding shares a single admission ID. A manual
  // retry after a saved decision gets a fresh, independently approved request.
  const [id, issued] = approval === undefined
    ? [input.action === "apply" ? input.finding : randomUUID(), String(Date.now())] : approval.split(".")
  const expires = Number(issued) + lifetime
  if (!validUuid(id) || (input.action === "apply" && input.finding !== id) ||
      Date.now() < Number(issued) || Date.now() >= expires) return { status: "expired" }
  const grant = await readProjectAiPolicy(pool, scope)
  if (!grant?.policy.enabled || !grant.policy.purposes.includes("review") || !grant.policy.purposes.includes("drafting") ||
      !grant.policy.fields.includes("question") || !grant.policy.fields.includes("document")) return { status: "denied" }
  const source = await withOrganisationRead(pool, scope, client => prepare(client, scope, input))
  if (typeof source === "string") return { status: source }
  const { route, depth, priorPence, projected, metadata } = source
  const choice = modelCatalogue().find(item => item.id === route)
  if (!choice) return { status: "denied" }
  const revision = input.revision + (projected ? 1 : 0)
  const question: ModelQuestion = {
    conversation: input.conversation, purpose: "review", field: "document", consistency: true, revision, route, depth,
    question: input.action === "repair" ? input.goal : recheck[input.locale],
  }
  const charge: { pence?: number } = {}
  const task: TaskContext = {
    metadata, contractCreated: source.created, version: grant.version, issuance: { id, issued },
    binding: JSON.stringify([input.action, input.locale, input.revision, source.opened, priorPence]),
    settled: pence => { charge.pence = pence },
  }
  // Re-price before saving, then authenticate the same payload again against
  // the committed revision at model admission. No transaction spans the call.
  const quote = await runModelQuestion(pool, scope, secret, question, undefined, undefined, undefined, { ...task, projected })
  if (quote.status !== "preview") return { status: quote.status === "answered" ? "invalid" : quote.status }
  if (priorPence + quote.maxPence > grant.policy.runPence) return { status: "budget" }
  if (Date.now() >= expires) return { status: "expired" }
  if (approval !== undefined && (approval.length !== quote.approval.length ||
      !timingSafeEqual(Buffer.from(approval), Buffer.from(quote.approval)))) return { status: "expired" }
  if (approval === undefined || execution === "validate") return {
    ...quote, priorPence, revision, expires: new Date(expires).toISOString(), retentionDays: choice.retentionDays,
  }
  task.lease = execution

  let decision: Extract<ReviewDecisionResult, { status: "saved" }> | undefined
  if (input.action === "apply") {
    const result = await decideReviewFinding(pool, scope, {
      conversation: input.conversation, turn: input.turn, finding: input.finding, revision: input.revision, status: "accepted",
    }, { created: source.created, version: grant.version, expires })
    if (result.status !== "saved") return { status: result.status }
    if (result.revision !== revision) return { status: "saved", decision: result, problem: "stale" }
    decision = result
  }

  const response = await runModelQuestion(pool, scope, secret, question, approval, undefined, undefined, task)
    .catch(() => ({ status: "uncertain" as const }))
  if (response.status === "answered" && charge.pence !== undefined) return decision
    ? { status: "saved", decision, conversation: response.conversation, pence: charge.pence }
    : { status: "answered", conversation: response.conversation, pence: charge.pence }
  const problem = response.status === "preview" || response.status === "answered" ? "uncertain" : response.status
  return decision ? { status: "saved", decision, problem, ...charge } : { status: problem, ...charge }
}
