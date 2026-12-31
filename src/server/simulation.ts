// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool } from "pg"
import type { AiPolicy } from "../lib/ai-policy.ts"
import { readDraft } from "../lib/contract.ts"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth } from "../lib/model-chat.ts"
import { committedPence, simulationStep, type Charge, type Dispatch, type Simulation, type SimulationCommand,
  type SimulationResult, type SimulationRole, type SimulationSetup, type Statement } from "../lib/simulation.ts"
import { prose } from "./agent-suggestions.ts"
import { readProjectAiPolicy, settleAiRun, type RunRequest } from "./ai-policy.ts"
import { simulationEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { estimatedPence, modelConnection } from "./model-catalogue.ts"
import { conversionRate, inputByteLimit, modelRequestBody, outputLimit, requestModelAnswer } from "./openai.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"
import { parseSimulationReply, simulationInput, simulationInstructions, simulationMaterial, validSetup } from "./simulation-exchange.ts"
import { createSimulationRun, finishSimulationStage, listSimulationRuns, readSimulationRun,
  reserveSimulationStage, stopSimulationRun, type SimulationHead } from "./simulation-store.ts"

// Server context only. The simulation action never accepts this from a client.
type PlanContext = SimulationHead & { version: number; depth: ReasoningDepth } & (
  | { phase: "quote"; issued: string }
  | { phase: "stage"; binding: string; maxPence: number; settled: (amount: number) => void }
)

const commandKeys = {
  list: ["conversation", "action"],
  start: ["conversation", "action", "id", "revision", "setup"],
  advance: ["conversation", "action", "id", "version", "humanText", "approval"],
  stop: ["conversation", "action", "id", "version"],
}
const identifier = (id: unknown) => typeof id === "string" && validUuid(id)
const positive = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647

function validCommand(cmd: SimulationCommand) {
  if (!cmd || typeof cmd !== "object" || Array.isArray(cmd) || !identifier(cmd.conversation) ||
      typeof cmd.action !== "string" || !Object.hasOwn(commandKeys, cmd.action) ||
      Object.keys(cmd).some(key => !commandKeys[cmd.action].includes(key))) return false
  if (cmd.action === "list") return true
  if (!identifier(cmd.id)) return false
  if (cmd.action === "start") return positive(cmd.revision) && validSetup(cmd.setup)
  return positive(cmd.version) && (cmd.action === "stop" ||
    ((cmd.humanText === undefined || Boolean(prose(cmd.humanText, 3000))) &&
      (cmd.approval === undefined || typeof cmd.approval === "string")))
}

async function materialFor(pool: Pool, scope: ContractScope, conversation: string, run: Simulation, plan?: SimulationHead) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [row] } = await client.query<{ draft: string }>(`
      SELECT r.draft::text AS draft
      FROM crossclause.contract_revision r
      JOIN crossclause.document_conversation c USING (organisation_id, project_id, contract_id)
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.actor_id, c.conversation_id, r.revision) =
        ($1, $2, $3, $4, $5, $6) AND crossclause.can_edit_project($1, $2)
        AND ($7::text IS NULL OR EXISTS (
          SELECT FROM crossclause.contract
          WHERE (organisation_id, project_id, contract_id, head_revision) = ($1, $2, $3, $6)
            AND extract(epoch FROM created_at)::text = $7
        ))
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation, run.revision,
      plan?.contractCreated ?? null])
    return row && simulationMaterial(readDraft(row.draft), run.setup)
  })
}

type Connection = NonNullable<ReturnType<typeof modelConnection>>
type Plan = { connection: Connection; body: string; preview: Dispatch }

function resolveRoutes(setup: SimulationSetup, policy: AiPolicy, depth: ReasoningDepth) {
  const allowed = new Set([modelFor("review", policy.routes), ...policy.routes?.choices ?? []])
  const connections = new Map<SimulationRole, Connection>()
  const destinations = new Set<string>()
  for (const role of ["claimant", "respondent", "arbiter"] as const) {
    const route = setup.routes[role]
    if (!allowed.has(route)) return null
    if (role === setup.human) continue
    const connection = modelConnection(route)
    if (!connection || (!connection.compatible && policy.provider !== "openai") ||
        (depth !== "auto" && !connection.choice.reasoning)) return null
    // Approval for one compatible endpoint never releases history to another.
    destinations.add(connection.compatible ? route : connection.endpoint)
    connections.set(role, connection)
  }
  return destinations.size === 1 ? connections : null
}

function approvalFor(secret: string, scope: ContractScope, conversation: string, run: Simulation, grant: number,
  rate: number, plans: Plan[], humanText: string | undefined, issued: string, context?: PlanContext) {
  const purpose = !context ? "simulation-v1" : context.phase === "quote"
    ? ["simulation-quote-v1", context.contractCreated]
    : ["simulation-stage-v1", context.binding, context.maxPence]
  return createHmac("sha256", secret).update(JSON.stringify([
    purpose, issued, scope.actorId, scope.organisationId, scope.projectId, scope.contractId,
    conversation, run.id, run.revision, run.version, grant, rate, humanText, plans,
  ])).digest("base64url")
}

async function dispatch(pool: Pool, scope: ContractScope, plan: Plan, charge: Charge, rate: number) {
  const answer = await requestModelAnswer(plan.connection, plan.body).catch(() => null)
  if (!answer) return null
  const { text, ...tokens } = answer
  const pence = estimatedPence(plan.connection.choice, rate, tokens.inputTokens, tokens.outputTokens)
  const settled = await settleAiRun(pool, scope, charge.id, pence, { model: charge.model, ...tokens }).catch(() => false)
  return settled ? { text, pence } : null
}

export async function runSimulation(pool: Pool, scope: ContractScope, secret: string, cmd: SimulationCommand,
  context?: PlanContext): Promise<SimulationResult> {
  if (!secret || ![scope.actorId, scope.organisationId, scope.projectId, scope.contractId].every(identifier)) return { status: "denied" }
  if (!validCommand(cmd)) return { status: "invalid" }
  const grant = await readProjectAiPolicy(pool, scope)
  if (!grant || !simulationEnabled(grant.policy)) return { status: "denied" }
  if (context && (context.version !== grant.version || context.expires <= Date.now())) return { status: "expired" }
  if (context && (!reasoningDepths.includes(context.depth) || (context.phase === "quote" && cmd.action !== "start"))) {
    return { status: "invalid" }
  }
  const { conversation } = cmd
  const { policy } = grant
  if (cmd.action === "list") {
    const runs = await listSimulationRuns(pool, scope, conversation)
    return { status: "listed", simulations: runs }
  }
  if (cmd.action === "stop") {
    const simulation = await stopSimulationRun(pool, scope, conversation, cmd.id, cmd.version)
    return simulation ? { status: "saved", simulation } : { status: "stale" }
  }
  const rate = conversionRate()
  if (rate === null) return { status: "unavailable" }
  const stored = cmd.action === "start" ? null : await readSimulationRun(pool, scope, conversation, cmd.id)
  const run: Simulation | null = cmd.action === "start" ? {
    id: cmd.id, revision: cmd.revision, setup: cmd.setup, version: 1, statements: [], charges: [],
    ...(context?.phase === "stage" && { reviewPlanBinding: context.binding }),
  } : stored
  if (!run || run.stopped || run.assessment || (cmd.action === "advance" && cmd.version !== run.version)) return { status: "stale" }
  if (context?.phase === "stage" && run.reviewPlanBinding !== context.binding) return { status: "stale" }
  if (run.pendingUntil) return { status: "busy" }
  const depth = context?.depth ?? depthFor("review", policy.routes)
  const connections = resolveRoutes(run.setup, policy, depth)
  if (!connections) return { status: "denied" }
  if ([...connections.values()].some(c => c.choice.retentionDays > policy.retentionDays)) return { status: "retention" }
  const material = await materialFor(pool, scope, conversation, run, context)
  if (!material) return { status: context ? "stale" : "invalid" }
  if (cmd.action === "start" && context?.phase !== "quote") {
    if (material.focusLabel) run.focusLabel = material.focusLabel
    const saved = await createSimulationRun(pool, scope, conversation, run, grant.version, context)
    return saved ? { status: "saved", simulation: run } : { status: "stale" }
  }

  const { round, missing, assessment } = simulationStep(run)
  const human = run.setup.human
  const needsHuman = Boolean(human && missing.includes(human))
  const supplied = cmd.action === "advance" ? cmd.humanText : undefined
  if (needsHuman !== (supplied !== undefined)) return { status: "invalid" }
  const humanText = supplied?.trim()
  const drafting = policy.purposes.includes("drafting")
  const roles: SimulationRole[] = assessment ? ["arbiter"] : missing.filter(role => role !== human)
  const plans = roles.map((role): Plan => {
    const connection = connections.get(role)!
    const { model, provider, origin, retentionDays } = connection.choice
    const instructions = simulationInstructions(role, round, drafting)
    const input = simulationInput(run, material, role, round)
    const body = modelRequestBody(connection, instructions, input, depth)
    const bytes = Buffer.byteLength(body)
    const maxPence = estimatedPence(connection.choice, rate, bytes + 512, outputLimit)
    return { connection, body, preview: { role, model, provider, origin, depth, maxPence, bytes, retentionDays, instructions, input } }
  })
  const calls = plans.map(plan => plan.preview)
  if (calls.some(call => call.bytes > Math.min(policy.maxBytes, inputByteLimit))) return { status: "size" }
  const committed = committedPence(run)
  const limitPence = context?.phase === "stage" ? Math.min(context.maxPence, policy.runPence) : policy.runPence
  if (committed + calls.reduce((n, call) => n + call.maxPence, 0) > limitPence) return { status: "budget" }
  const sign = (issued: string) => approvalFor(secret, scope, conversation, run, grant.version, rate, plans, humanText, issued, context)
  if (cmd.action === "start" || cmd.approval === undefined) {
    const issued = context?.phase === "quote" ? context.issued : String(Date.now())
    return { status: "preview", calls, approval: issued + "." + sign(issued), limitPence, committedPence: committed }
  }
  if (!/^\d{13}\.[\w-]{43}$/.test(cmd.approval)) return { status: "expired" }
  const [issued, signature] = cmd.approval.split(".")
  const age = Date.now() - Number(issued)
  if (age < 0 || age > 300_000 || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(issued)))) return { status: "expired" }

  // Claim the exact version and reserve the whole stage before either request
  // leaves the installation. No database transaction spans a network call.
  const charges: Charge[] = calls.map(({ role, model, provider, depth, maxPence }) => ({
    id: randomUUID(), role, model, provider, depth, maxPence, round, status: "pending",
  }))
  const requests: RunRequest[] = calls.map((call, i) => ({
    id: charges[i].id, version: grant.version, provider: policy.provider, purpose: "review",
    fields: round > 1 || assessment ? ["question", "document", "history"] : ["question", "document"],
    bytes: call.bytes, retentionDays: call.retentionDays, maxPence: call.maxPence,
    details: { contractId: scope.contractId, model: call.model, route: run.setup.routes[call.role],
      pencePerDollar: rate, providerLabel: call.provider, depth },
  }))
  const statements: Statement[] = [...run.statements]
  if (human && humanText) statements.push({ side: human, round, argument: humanText, citations: [] })
  const pending = { ...run, version: run.version + 1, statements, charges: [...run.charges, ...charges], pendingUntil: Date.now() + 120_000 }
  // An interrupted case may be resumed in the standalone tool, with its own
  // approval. Those separately authorised results cannot complete a plan.
  if (!context) delete pending.reviewPlanBinding
  const admitted = await reserveSimulationStage(pool, scope, conversation, run, pending, requests, context)
  if (admitted !== "reserved") return { status: admitted }

  const answers = await Promise.all(plans.map((plan, i) => dispatch(pool, scope, plan, charges[i], rate)))
  if (context?.phase === "stage") context.settled(answers.reduce((sum, answer) => sum + (answer?.pence ?? 0), 0))
  const finished: Simulation = { ...pending, version: pending.version + 1, statements: [...statements], charges: [...run.charges] }
  delete finished.pendingUntil
  answers.forEach((answer, index) => {
    const charge = charges[index]
    const reply = answer && parseSimulationReply(answer.text, material, run.revision, charge.role, round, charge.model, drafting)
    finished.charges.push(answer ? { ...charge, status: reply ? "settled" : "invalid", pence: answer.pence }
      : { ...charge, status: "uncertain" })
    if (reply && "side" in reply) finished.statements.push(reply)
    else if (reply) finished.assessment = reply
  })
  finished.statements.sort((a, b) => a.round - b.round || a.side.localeCompare(b.side))
  const saved = await finishSimulationStage(pool, scope, conversation, pending, finished, grant.version)
  return saved ? { status: "saved", simulation: finished } : { status: "withheld" }
}
