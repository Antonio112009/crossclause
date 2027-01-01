// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { admitCheck, type StepLease } from "./background-admission.ts"
import { planKinds, type PlanDispatch, type PlanRecord, type PlanResponse,
  type PlanStepQuote, type ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import { isClauseId } from "../lib/contract.ts"
import { researchTopics, type ResearchSnapshot } from "../lib/legal-research.ts"
import { isPlanNegotiation } from "../lib/plan-negotiation.ts"
import type { PlanSimulationInput } from "../lib/plan-simulation.ts"
import { resolvePlanMemory } from "./plan-memory.ts"
import { runPlanNegotiation } from "./plan-negotiation.ts"
import { previewPlanSimulation, runPlanSimulation } from "./plan-simulation.ts"
import { attackProfiles } from "../lib/contract-attack.ts"
import { depthFor, modelFor, reasoningDepths, type ModelQuestion } from "../lib/model-chat.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { documentConversationsEnabled, recordLocalPlanTurn } from "./document-conversations.ts"
import { modelCatalogue } from "./model-catalogue.ts"
import { runModelQuestion } from "./model-chat.ts"
import { claimContinuation, readReviewTrail } from "./review-trail.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const lifetime = 300_000
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const fields = ["conversation", "after", "revision", "goal", "steps", "locale", "role", "profile", "route", "depth", "research", "negotiation", "memory", "issue"]

function validRequest(request: ReviewPlanRequest) {
  return request && typeof request === "object" && !Array.isArray(request) &&
    Object.keys(request).every(key => fields.includes(key)) && uuid(request.conversation) &&
    (request.after === undefined || uuid(request.after)) &&
    Number.isSafeInteger(request.revision) && request.revision >= 1 && request.revision <= 2_147_483_647 &&
    typeof request.goal === "string" && request.goal.length <= 6000 && request.goal.trim() && !request.goal.includes("\0") &&
    Array.isArray(request.steps) && request.steps.length > 0 && request.steps.length <= planKinds.length &&
    new Set(request.steps).size === request.steps.length && [...request.steps].every(kind => planKinds.includes(kind)) &&
    (request.steps.includes("negotiation") ? isPlanNegotiation(request.negotiation) : request.negotiation === undefined) &&
    (request.steps.includes("simulation") ? typeof request.issue === "string" && request.issue.trim().length > 0 &&
      request.issue.length <= 1500 : request.issue === undefined) &&
    (request.steps.includes("memory") ? Array.isArray(request.memory) : request.memory === undefined) &&
    (request.steps.includes("research") ? request.research && typeof request.research === "object" &&
      Object.keys(request.research).length === 4 && isClauseId(request.research.clause) &&
      typeof request.research.topic === "string" && Object.hasOwn(researchTopics, request.research.topic) &&
      typeof request.research.route === "string" && request.research.route.length <= 80 &&
      reasoningDepths.includes(request.research.depth) : request.research === undefined) &&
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
  request: ReviewPlanRequest, dispatch?: PlanDispatch, execution?: "validate" | StepLease,
  pinDestination?: (binding: string) => void): Promise<PlanResponse> {
  const { actorId, organisationId, projectId, contractId } = scope
  if (!documentConversationsEnabled() || !secret || ![actorId, organisationId, projectId, contractId].every(uuid)) {
    return { status: "denied" }
  }
  if (!validRequest(request)) return { status: "invalid" }
  const { conversation, revision, steps, goal, role, profile, locale, route, depth } = request
  if (dispatch !== undefined && (!dispatch || typeof dispatch !== "object" || Array.isArray(dispatch) ||
    Object.keys(dispatch).some(key => !["index", "approval", "snapshot", "stageApproval"].includes(key)) ||
    (dispatch.stageApproval !== undefined && (steps[dispatch.index] !== "simulation" ||
      typeof dispatch.stageApproval !== "string" || dispatch.stageApproval.length > 200)) ||
    (request.research ? !dispatch.snapshot || typeof dispatch.snapshot !== "object" : dispatch.snapshot !== undefined) ||
    !Number.isInteger(dispatch.index) || dispatch.index < 0 || dispatch.index >= steps.length ||
    typeof dispatch.approval !== "string" || dispatch.approval.length > 400)) return { status: "invalid" }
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
  const { after } = request
  const trail = after ? await withOrganisationRead(pool, scope, client =>
    readReviewTrail(client, scope, conversation, revision, after, dispatch ? id : undefined)) : null
  if (after && !trail) return { status: "stale" }
  if (trail && (role !== trail.role || steps.some(kind => trail.kinds.includes(kind)))) return { status: "invalid" }
  // Competing continuations, including the original next step, use one admission
  // and transcript slot. Quoting a replacement never consumes that slot.
  if (trail?.next && !dispatch) ids[0] = trail.next
  const priorPence = trail?.spentPence ?? 0
  const metered = steps.some(kind => !["integrity", "scenarios", "memory"].includes(kind))
  const grant = metered ? await readProjectAiPolicy(pool, scope) : null
  if (metered && (!grant || !grant.policy.enabled || !grant.policy.fields.includes("question"))) return { status: "denied" }
  const memory = request.memory && await withOrganisationRead(pool, scope, client =>
    resolvePlanMemory(client, scope, request.memory))
  if (request.memory && !memory) return { status: "stale" }
  const quotes: PlanStepQuote[] = []
  const calls = new Map<number, { question: ModelQuestion; approval: string; snapshot?: ResearchSnapshot }>()
  const bindings: string[] = []
  let negotiationApproval: string | undefined
  let simulation: PlanSimulationInput | undefined
  let maxPence = 0
  for (const [index, kind] of steps.entries()) {
    if (kind === "integrity" || kind === "scenarios" || kind === "memory") {
      quotes.push({ kind, maxPence: 0 })
      bindings.push(kind === "memory" ? memory!.binding : kind)
      continue
    }
    if (!grant) return { status: "denied" }
    const issuance = { id: ids[index], issued }
    const batch = { issuance, contractCreated: basis.created, version: grant.version, role, pinDestination }
    let quote: PlanStepQuote
    if (kind === "simulation") {
      simulation = { conversation, revision, id: issuance.id, issue: request.issue!, role, issued, locale,
        version: grant.version, contractCreated: basis.created, route: route ?? modelFor("review", grant.policy.routes),
        depth: depth ?? depthFor("review", grant.policy.routes) }
      const result = await previewPlanSimulation(pool, scope, secret, simulation)
      if (result.status !== "preview") return { ...result, index }
      bindings.push(result.binding)
      quote = { kind, maxPence: result.maxPence, calls: result.calls }
    } else if (kind === "negotiation") {
      const result = await runPlanNegotiation(pool, scope, secret, request, batch)
      if (result.status !== "preview") return { status: result.status === "reviewed" ? "invalid" : result.status, index }
      const { status: _, approval, ...call } = result
      negotiationApproval = approval
      bindings.push(approval)
      quote = { kind, maxPence: call.maxPence, call }
    } else {
      const research = kind === "research" ? request.research : undefined
      const question: ModelQuestion = research ? {
        conversation, revision, question: goal.trim(), field: "clause", clause: research.clause, agent: true,
        research: research.topic, purpose: "drafting", route: research.route, depth: research.depth,
      } : {
        conversation, revision, question: goal.trim(), field: "document", purpose: "review", consistency: true, route, depth,
        ...(kind === "attack" && { attack: { profile,
          protectedParty: role === "supplier" ? "Supplier" : "Client", opponent: role === "supplier" ? "Client" : "Supplier" } }),
      }
      // A dispatch must reproduce the quoted snapshot. Only the explicit preview can contact publishers.
      const result = await runModelQuestion(pool, scope, secret, question, undefined, research ? dispatch?.snapshot : undefined, batch)
      if (result.status !== "preview") return { status: result.status === "answered" ? "invalid" : result.status, index }
      const choice = modelCatalogue().find(item => item.id === (question.route ?? modelFor(question.purpose, grant.policy.routes)))
      if (!choice) return { status: "denied" }
      const { model, provider, origin, instructions, input, bytes, approval, research: snapshot } = result
      quote = { kind, maxPence: result.maxPence, ...(snapshot && { snapshot }),
        call: { model, provider, origin, instructions, input, bytes, ...(result.wholeSelection && { wholeSelection: true }),
          depth: result.depth, maxPence: result.maxPence, retentionDays: choice.retentionDays } }
      calls.set(index, { question, approval, snapshot })
      bindings.push(approval)
    }
    maxPence += quote.maxPence
    if (!Number.isSafeInteger(maxPence) || quote.maxPence < 0 ||
      priorPence + maxPence > grant.policy.runPence || maxPence > grant.policy.monthlyPence) return { status: "budget", index }
    quotes.push(quote)
  }
  const expected = createHmac("sha256", secret).update(JSON.stringify([
    "chat-review-plan-v3", issued, id, ids, actorId, organisationId, projectId, contractId, basis.created, basis.opened,
    after, trail?.binding, priorPence,
    conversation, revision, steps, goal, role, profile, locale, route, depth, grant?.version, maxPence, bindings,
    request.issue, request.research, request.negotiation, request.memory,
  ])).digest("base64url")
  if (Date.now() >= expiry) return { status: "expired" }
  const preview = {
    status: "preview" as const, id, approval: [issued, id, ...ids, expected].join("."), expires: new Date(expiry).toISOString(),
    maxPence, quotes, ...(trail && { priorPence }), ...(grant && { runPence: grant.policy.runPence }),
  }
  if (!dispatch) return preview
  if (!signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return { status: "expired" }
  const { index, stageApproval } = dispatch
  const plan: PlanRecord = { id, stepIndex: index, steps, revision, role, maxPence, ...(after && { after }),
    next: ids[index + 1] ?? randomUUID(),
    remainderPence: quotes.slice(index + 1).reduce((sum, item) => sum + item.maxPence, 0) }
  const blocked = await progress(pool, scope, conversation, ids, plan)
  if (blocked) return { status: blocked, index }
  if (Date.now() >= expiry) return { status: "expired", index }
  // Enqueue validates the exact approval without spending a continuation slot.
  if (execution === "validate") return preview
  const predecessor = index > 0 ? ids[index - 1] : after
  // A paused job must not consume the previous turn's one continuation
  // slot. Take the slot with the reservation or local result. Interactive
  // specialists keep their separate, multi-stage admission protocol.
  const admit = async (client: PoolClient) => await admitCheck(client, id, execution, quotes[index].maxPence) &&
    (!predecessor || await claimContinuation(client, scope, conversation, predecessor, id))
  if (predecessor && (steps[index] === "simulation" || steps[index] === "negotiation")) {
    const claimed = await withOrganisationWrite(pool, scope, client =>
      claimContinuation(client, scope, conversation, predecessor, id))
    if (!claimed) return { status: "duplicate", index }
    if (Date.now() >= expiry) return { status: "expired", index }
  }
  const save = (context?: Parameters<typeof recordLocalPlanTurn>[6]) =>
    recordLocalPlanTurn(pool, scope, request, ids[index], plan, basis.created, context)
  if (quotes[index].kind === "simulation" && simulation && grant) {
    const result = await runPlanSimulation(pool, scope, secret, simulation, stageApproval)
    if (result.status !== "assessed") return result
    const { pence, answer, passages } = result
    plan.chargedPence = pence
    const saved = await save({ receipt: { version: grant.version, answer, passages } }).catch(() => null)
    return saved ? { status: "completed", conversation: saved, pence } : { status: "withheld", index, pence }
  }
  const charge: { pence?: number } = {}
  const settled = (pence: number) => { charge.pence = pence }
  if (quotes[index].kind === "negotiation" && negotiationApproval && grant) {
    const result = await runPlanNegotiation(pool, scope, secret, request, {
      issuance: { id: ids[index], issued }, contractCreated: basis.created, version: grant.version, settled,
    }, negotiationApproval).catch(() => null)
    if (!result || result.status === "preview") return { status: "uncertain", index, ...charge }
    if (result.status !== "reviewed") return { status: result.status, index, ...charge }
    const { pence, findings } = result
    plan.chargedPence = pence
    const saved = await save({ receipt: { version: grant.version } }).catch(() => null)
    return saved ? { status: "completed", conversation: saved, pence, negotiation: findings[0] } :
      { status: "withheld", index, pence }
  }
  const call = calls.get(index)
  if (!call) {
    const saved = await save({ memoryBinding: memory?.binding, admit })
    return saved ? { status: "completed", conversation: saved, pence: 0 } : { status: "stale", index }
  }
  if (!grant) return { status: "denied" }
  const result = await runModelQuestion(pool, scope, secret, call.question, call.approval, call.snapshot, {
    issuance: { id: ids[index], issued }, contractCreated: basis.created, version: grant.version, role, plan, settled, admit,
  }).catch(() => null)
  if (!result || result.status === "preview") return { status: "uncertain", index, ...charge }
  if (result.status !== "answered") return { status: result.status, index, ...charge }
  if (charge.pence === undefined) return { status: "uncertain", index }
  return { status: "completed", conversation: result.conversation, pence: charge.pence }
}
