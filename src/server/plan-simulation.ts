// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import english from "../i18n/messages/en-GB.json" with { type: "json" }
import russian from "../i18n/messages/ru.json" with { type: "json" }
import type { PlanFailure } from "../lib/chat-review-plan.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import type { PlanSimulationInput, PlanSimulationStage } from "../lib/plan-simulation.ts"
import type { Dispatch, Simulation, SimulationCommand } from "../lib/simulation.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { simulationEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { estimatedPence, modelConnection } from "./model-catalogue.ts"
import { conversionRate, inputByteLimit, outputLimit } from "./openai.ts"
import { runSimulation } from "./simulation.ts"
import { readSimulationRun } from "./simulation-store.ts"

type Quotation = { status: "preview"; binding: string; calls: Dispatch[]; maxPence: number }
type Summary = { status: "assessed"; pence: number; answer: string; passages: ChatPassage[] }

function opening(input: PlanSimulationInput): Extract<SimulationCommand, { action: "start" }> {
  const { id, conversation, revision, issue, role, locale, route } = input
  const { supplier, client } = (locale === "ru" ? russian : english).contractAttack
  return { action: "start", id, conversation, revision, setup: {
    claimant: role === "supplier" ? supplier : client,
    respondent: role === "supplier" ? client : supplier,
    issue, facts: "", assumptions: "", evidence: "", rounds: 2,
    routes: { claimant: route, respondent: route, arbiter: route },
  } }
}

function context(input: PlanSimulationInput) {
  return { version: input.version, depth: input.depth, contractCreated: input.contractCreated,
    expires: Number(input.issued) + 300_000 }
}

// The first two requests are already known. Subsequent replies determine the
// next two requests and the assessment. Bound all three by the enforced byte
// and output limits, then show their exact prices at each separate approval.
export async function previewPlanSimulation(pool: Pool, scope: ContractScope, secret: string, input: PlanSimulationInput):
  Promise<Quotation | PlanFailure> {
  if (!/^\d{13}$/.test(input.issued) || Number(input.issued) > Date.now() ||
      (input.role !== "supplier" && input.role !== "client") || !input.contractCreated) return { status: "invalid" }
  const grant = await readProjectAiPolicy(pool, scope)
  if (!grant || !simulationEnabled(grant.policy) || grant.version !== input.version) return { status: "denied" }
  const connection = modelConnection(input.route)
  const rate = conversionRate()
  if (!connection || rate === null) return { status: "unavailable" }
  const result = await runSimulation(pool, scope, secret, opening(input), {
    ...context(input), phase: "quote", issued: input.issued,
  })
  if (result.status === "listed" || result.status === "saved") return { status: "invalid" }
  if (result.status !== "preview") return result
  const bytes = Math.min(grant.policy.maxBytes, inputByteLimit)
  const laterCall = estimatedPence(connection.choice, rate, bytes + 512, outputLimit)
  const maxPence = result.calls.reduce((total, call) => total + call.maxPence, 3 * laterCall)
  if (maxPence > grant.policy.runPence || maxPence > grant.policy.monthlyPence) return { status: "budget" }
  return { status: "preview", binding: result.approval, calls: result.calls, maxPence }
}

function settled(simulation: Simulation) {
  return simulation.charges.reduce((sum, charge) => sum + (charge.pence ?? 0), 0)
}

// Only a server-validated assessment can produce the plan receipt. Keep the
// complete two-sided transcript in the private case, outside model history.
function summary(run: Simulation, input: PlanSimulationInput): Summary {
  const assessment = run.assessment!
  const { assessment: title, missing } = (input.locale === "ru" ? russian : english).simulation
  const answer = title + " · " + assessment.reasoning + "\n\n" + missing + "\n" + assessment.missing
  const passages = assessment.citations.map(({ clause, revision, label }) => ({
    clause, revision, label: Array.from(label).slice(0, 90).join(""),
  }))
  return { status: "assessed", pence: settled(run), answer, passages }
}

export async function runPlanSimulation(pool: Pool, scope: ContractScope, secret: string, input: PlanSimulationInput,
  stageApproval?: string): Promise<PlanSimulationStage | Summary | PlanFailure> {
  const { conversation, id } = input
  const quote = await previewPlanSimulation(pool, scope, secret, input)
  if (quote.status !== "preview") return quote
  let pence = 0
  const stage = {
    ...context(input), phase: "stage" as const, binding: quote.binding, maxPence: quote.maxPence,
    settled: (amount: number) => { pence += amount },
  }
  let run = await readSimulationRun(pool, scope, conversation, id)
  if (!run) {
    if (stageApproval !== undefined) return { status: "expired" }
    const start = await runSimulation(pool, scope, secret, opening(input), stage)
    if (start.status === "preview" || start.status === "listed") return { status: "invalid" }
    if (start.status !== "saved") return start
    run = start.simulation
  }
  if (run.reviewPlanBinding !== stage.binding || run.stopped || run.assessment) return { status: "stale" }
  pence = settled(run)
  if (run.pendingUntil) return { status: "busy", pence }
  // Recovery and paid retries belong to the dedicated simulation tool. Never
  // carry on with a partial round or reinterpret an unresolved charge as zero.
  if (run.charges.some(item => item.status !== "settled")) return { status: "stale", pence }
  if (stageApproval !== undefined) {
    const result = await runSimulation(pool, scope, secret, {
      action: "advance", conversation, id, version: run.version, approval: stageApproval,
    }, stage).catch(() => null)
    if (!result) return { status: "uncertain", pence }
    if (result.status === "preview" || result.status === "listed") return { status: "invalid", pence }
    if (result.status !== "saved") return { status: result.status, pence }
    run = result.simulation
    if (run.charges.some(item => item.status === "uncertain")) return { status: "uncertain", pence }
    if (run.charges.some(item => item.status !== "settled")) return { status: "invalidReview", pence }
    if (run.assessment) return summary(run, input)
  }
  // Preparing the next stage is local. Even "Run approved plan" receives
  // a pause here and cannot send either statement or the arbiter's request.
  const preview = await runSimulation(pool, scope, secret, {
    action: "advance", conversation, id, version: run.version,
  }, stage).catch(() => null)
  if (!preview) return { status: "unavailable", pence }
  if (preview.status === "saved" || preview.status === "listed") return { status: "invalid", pence }
  if (preview.status !== "preview") return { status: preview.status, pence }
  return { status: "stage", simulation: run, preview, pence }
}
