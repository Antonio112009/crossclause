// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool } from "pg"
import { planKinds, type PlanDispatch, type PlanRecord, type PlanResponse,
  type PlanStepQuote, type ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import { attackProfiles } from "../lib/contract-attack.ts"
import { modelFor, reasoningDepths, type ModelQuestion } from "../lib/model-chat.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { documentConversationsEnabled, recordLocalPlanTurn } from "./document-conversations.ts"
import { modelCatalogue } from "./model-catalogue.ts"
import { runModelQuestion } from "./model-chat.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"

const lifetime = 300_000
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const fields = ["conversation", "revision", "goal", "steps", "locale", "role", "profile", "route", "depth"]

function validRequest(request: ReviewPlanRequest) {
  return request && typeof request === "object" && !Array.isArray(request) &&
    Object.keys(request).every(key => fields.includes(key)) && uuid(request.conversation) &&
    Number.isSafeInteger(request.revision) && request.revision >= 1 && request.revision <= 2_147_483_647 &&
    typeof request.goal === "string" && request.goal.length <= 6000 && request.goal.trim() && !request.goal.includes("\0") &&
    Array.isArray(request.steps) && request.steps.length > 0 && request.steps.length <= planKinds.length &&
    new Set(request.steps).size === request.steps.length && [...request.steps].every(kind => planKinds.includes(kind)) &&
    (request.locale === "ru" || request.locale === "en-GB") && (request.role === "client" || request.role === "supplier") &&
    attackProfiles.includes(request.profile) && (request.depth === undefined || reasoningDepths.includes(request.depth)) &&
    (request.route === undefined || (typeof request.route === "string" && request.route.length > 0 && request.route.length <= 80))
}

// Pin both the contract generation and the private conversation. The same
// conversation UUID can legitimately occur under two different accounts.
function readBasis(pool: Pool, scope: ContractScope, conversation: string) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ created: string; opened: string; revision: number }>(`
      SELECT extract(epoch FROM c.created_at)::text AS created,
        extract(epoch FROM thread.created_at)::text AS opened, c.head_revision AS revision
      FROM crossclause.contract AS c JOIN crossclause.document_conversation AS thread
        USING (organisation_id, project_id, contract_id)
      WHERE (thread.organisation_id, thread.project_id, thread.contract_id, thread.actor_id, thread.conversation_id)
        = ($1, $2, $3, $4, $5) AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation])
    return rows[0]
  })
}

async function progress(pool: Pool, scope: ContractScope, conversation: string, ids: string[], plan: PlanRecord) {
  const turns = await withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; revision: number; plan: string | null; position: string | null }>(`
      SELECT request_id AS id, revision, review_plan->>'id' AS plan, review_plan->>'stepIndex' AS position
      FROM crossclause.document_conversation_turn
      WHERE (organisation_id, project_id, contract_id, actor_id, conversation_id)
        = ($1, $2, $3, $4, $5) AND request_id = ANY($6::uuid[])
      ORDER BY document_conversation_turn.position
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation, ids])
    return rows
  })
  if (turns.some(turn => turn.id === ids[plan.stepIndex])) return "duplicate"
  // A local question with the right request UUID is not proof of a completed check.
  if (turns.length !== plan.stepIndex || turns.some((turn, index) =>
    turn.id !== ids[index] || turn.revision !== plan.revision || turn.plan !== plan.id || turn.position !== String(index))) return "order"
}

// A plan preview makes no model requests. Reconstruct all exact calls, including
// their single-use approvals, before each dispatch. Only the outer MAC leaves
// the server, so consent cannot be reused on the individual chat action.
export async function runChatReviewPlan(pool: Pool, scope: ContractScope, secret: string,
  request: ReviewPlanRequest, dispatch?: PlanDispatch): Promise<PlanResponse> {
  const { actorId, organisationId, projectId, contractId } = scope
  if (!documentConversationsEnabled() || !secret || ![actorId, organisationId, projectId, contractId].every(uuid)) {
    return { status: "denied" }
  }
  if (!validRequest(request)) return { status: "invalid" }
  const { conversation, revision, steps, goal, role, profile, locale, route, depth } = request
  if (dispatch !== undefined && (!dispatch || typeof dispatch !== "object" || Array.isArray(dispatch) ||
    Object.keys(dispatch).some(key => key !== "index" && key !== "approval") ||
    !Number.isInteger(dispatch.index) || dispatch.index < 0 || dispatch.index >= steps.length ||
    typeof dispatch.approval !== "string" || dispatch.approval.length > 260)) return { status: "invalid" }
  const [issued, id, ...ids] = dispatch ? dispatch.approval.split(".") :
    [String(Date.now()), randomUUID(), ...steps.map(() => randomUUID())]
  const signature = dispatch && ids.pop()
  const expiry = Number(issued) + lifetime
  if (!/^\d{13}$/.test(issued) || Number(issued) > Date.now() || expiry <= Date.now() ||
    ids.length !== steps.length || ![id, ...ids].every(uuid) || new Set([id, ...ids]).size !== ids.length + 1 ||
    (dispatch && !/^[\w-]{43}$/.test(signature ?? ""))) return { status: "expired" }

  const basis = await readBasis(pool, scope, conversation)
  if (!basis) return { status: "denied" }
  if (basis.revision !== revision) return { status: "stale" }
  const metered = steps.some(kind => kind === "review" || kind === "attack")
  const grant = metered ? await readProjectAiPolicy(pool, scope) : null
  if (metered && (!grant || !grant.policy.purposes.includes("review") ||
    !grant.policy.fields.includes("question") || !grant.policy.fields.includes("document"))) return { status: "denied" }
  const choice = grant && modelCatalogue().find(item => item.id === (route ?? modelFor("review", grant.policy.routes)))
  const quotes: PlanStepQuote[] = []
  const calls = new Map<number, { question: ModelQuestion; approval: string }>()
  let maxPence = 0
  for (const [index, kind] of steps.entries()) {
    if (kind === "integrity" || kind === "scenarios") {
      quotes.push({ kind, maxPence: 0 })
      continue
    }
    if (!grant || !choice) return { status: "denied" }
    const question: ModelQuestion = {
      conversation, revision, question: goal.trim(), field: "document", purpose: "review", consistency: true, route, depth,
      ...(kind === "attack" && { attack: { profile,
        protectedParty: role === "supplier" ? "Supplier" : "Client", opponent: role === "supplier" ? "Client" : "Supplier" } }),
    }
    const result = await runModelQuestion(pool, scope, secret, question, undefined, undefined, {
      issuance: { id: ids[index], issued }, contractCreated: basis.created, version: grant.version, role,
    })
    if (result.status !== "preview") return { status: result.status === "answered" ? "invalid" : result.status, index }
    const { model, provider, origin, instructions, input, bytes, approval } = result
    maxPence += result.maxPence
    if (!Number.isSafeInteger(maxPence) || result.maxPence < 0 ||
      maxPence > grant.policy.runPence || maxPence > grant.policy.monthlyPence) return { status: "budget", index }
    quotes.push({ kind, maxPence: result.maxPence, call: { model, provider, origin, instructions, input, bytes,
      depth: result.depth, maxPence: result.maxPence, retentionDays: choice.retentionDays } })
    calls.set(index, { question, approval })
  }
  const expected = createHmac("sha256", secret).update(JSON.stringify([
    "chat-review-plan-v1", issued, id, ids, actorId, organisationId, projectId, contractId, basis.created, basis.opened,
    conversation, revision, steps, goal, role, profile, locale, route, depth, grant?.version, maxPence,
    steps.map((_, index) => calls.get(index)?.approval),
  ])).digest("base64url")
  if (Date.now() >= expiry) return { status: "expired" }
  if (!dispatch) return {
    status: "preview", approval: [issued, id, ...ids, expected].join("."), expires: new Date(expiry).toISOString(),
    maxPence, quotes, ...(grant && { runPence: grant.policy.runPence }),
  }
  if (!signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return { status: "expired" }
  const { index } = dispatch
  const plan: PlanRecord = { id, stepIndex: index, steps, revision, role, maxPence }
  const blocked = await progress(pool, scope, conversation, ids, plan)
  if (blocked) return { status: blocked, index }
  if (Date.now() >= expiry) return { status: "expired", index }
  const call = calls.get(index)
  if (!call) {
    const saved = await recordLocalPlanTurn(pool, scope, request, ids[index], plan, basis.created)
    return saved ? { status: "completed", conversation: saved, pence: 0 } : { status: "stale", index }
  }
  if (!grant) return { status: "denied" }
  const charge: { pence?: number } = {}
  const result = await runModelQuestion(pool, scope, secret, call.question, call.approval, undefined, {
    issuance: { id: ids[index], issued }, contractCreated: basis.created, version: grant.version, role, plan,
    settled: pence => { charge.pence = pence },
  }).catch(() => null)
  if (!result || result.status === "preview") return { status: "uncertain", index, ...charge }
  if (result.status !== "answered") return { status: result.status, index, ...charge }
  if (charge.pence === undefined) return { status: "uncertain", index }
  return { status: "completed", conversation: result.conversation, pence: charge.pence }
}
