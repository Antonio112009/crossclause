// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "./agent-edits.ts"
import type { PlanKind, PlanRecord } from "./chat-review-plan.ts"
import { independentReviewFindings, type ContractReview } from "./contract-review.ts"
import type { ModelUsage } from "./model-chat.ts"

type DocumentRef = {
  projectId: string; project: string; contractId: string; contract: string; head: number
}
export type CentreTurn = DocumentRef & {
  id: string; createdAt: string; conversation: string; session: string; revision: number
  question: string; answer: string; usage: ModelUsage | null; edits: AgentEdit[] | null
  review: ContractReview | null; plan: PlanRecord | null; research: boolean
}
export type CentreCall = DocumentRef & {
  id: string; createdAt: string; purpose: string; model: string; provider: string
  maxPence: number; pence: number | null; simulation?: string
}
export type CentreCase = DocumentRef & {
  id: string; createdAt: string; conversation: string; session: string; revision: number
  issue: string; assessment: string | null; stopped: boolean | null; statements: number; rounds: number
}
export type CentreSource = { turns: CentreTurn[]; calls: CentreCall[]; cases?: CentreCase[] }

export const taskStates = ["decision", "reserved", "unfinished", "completed", "historical", "stopped", "receipt"] as const
export type TaskState = typeof taskStates[number]
type Kind = PlanKind | "plan" | "repair" | "recheck" | "modelReview" | "chat" | "drafting" | "translation"
type Step = {
  turn?: string; kind: Kind; time: string; revision?: number; model?: string
  summary: string; openCalls: number; pending: number; accepted: number; rejected: number; outdated: number
  preview?: { clause: string; before: string; after: string }[]
  clarification?: string
  applied?: number; needsInput: boolean; findings: number; pence: number; held: number; calls: number
}
export type CentreTask = DocumentRef & {
  id: string; kind: Kind; time: string; status: TaskState; conversation?: string; session?: string
  simulation?: string; arguments?: { done: number; total: number }
  target?: string; title: string; steps: Step[]; remaining: PlanKind[]; forecast?: number
  pending: number; pence: number; held: number; openCalls: number
}
export type CentreSnapshot = { asOf: string; tasks: CentreTask[]; pence: number; held: number }

function documentRef({ projectId, project, contractId, contract, head }: DocumentRef) {
  return { projectId, project, contractId, contract, head }
}

function purpose(value?: string): Kind {
  if (value === "review") return "modelReview"
  return value === "translation" || value === "drafting" ? value : "chat"
}

function kindOf(turn: CentreTurn): Kind {
  return turn.plan?.steps[turn.plan.stepIndex] ?? turn.review?.task?.kind ??
    (turn.review?.attack ? "attack" : turn.review ? "review" : turn.research ? "research" : purpose(turn.usage?.purpose))
}

function brief(value: string, limit: number) {
  const compact = value.replace(/\s+/gu, " ").trim()
  return compact.length <= limit ? compact : Array.from(compact).slice(0, limit).join("") + "…"
}

function costs(calls: CentreCall[]) {
  return {
    pence: calls.reduce((sum, call) => sum + (call.pence ?? 0), 0),
    held: calls.reduce((sum, call) => sum + (call.pence === null ? call.maxPence : 0), 0),
    openCalls: calls.filter(call => call.pence === null).length,
  }
}

// Match the editor's rule. Accepting an independent sibling may leave a
// proposal current, but a manual revision cannot be bridged this way.
function decisions({ head, revision, review, edits }: CentreTurn) {
  const findings = review?.findings ?? []
  const approved = findings.filter(f => f.edits[0]?.status === "accepted")
  const changes = [...(edits ?? []), ...findings.flatMap(f => f.edits)]
  const applied = changes.filter(e => e.status === "accepted").map(e => e.appliedRevision)
  const versions = new Set(applied)
  const current = versions.size === head - revision && applied.every(v => v && v > revision && v <= head)
  const pending = changes.filter(e => e.status === "pending")
  const stale = new Set(findings.filter(f => approved.some(other => !independentReviewFindings(f, other)))
    .flatMap(f => f.edits))
  const available = current ? pending.filter(edit => !stale.has(edit)) : []
  const question = review?.task?.kind === "repair" && revision === head ?
    findings.find(f => !f.edits.length && !!f.question)?.question : undefined
  const latest = Math.max(0, ...applied.map(value => value ?? 0))
  return {
    pending: available.length, outdated: pending.length - available.length, accepted: applied.length,
    ...(available.length && { preview: available.map(e => ({
      clause: e.label, before: brief(e.original, 300), after: brief(e.replacement, 300),
    })) }),
    rejected: changes.filter(e => e.status === "rejected").length,
    ...(latest && { applied: latest }),
    needsInput: !!question, ...(question && { clarification: brief(question, 240) }),
  }
}

function progress(turn: CentreTurn, calls: CentreCall[]): Step {
  const model = turn.usage?.model ?? calls[0]?.model
  return {
    turn: turn.id, kind: kindOf(turn), time: turn.createdAt, revision: turn.revision,
    summary: brief(turn.answer, 420), findings: turn.review?.findings.length ?? turn.plan?.local?.attention ?? 0,
    ...decisions(turn), model, calls: calls.length, ...costs(calls),
  }
}

// Group only by durable identities. Neither matching goals nor adjacent
// timestamps establish that a charge or recheck belongs to this task.
function threads(turns: CentreTurn[]) {
  const groups: CentreTurn[][] = []
  const requests = new Map<string, CentreTurn[]>()
  const plans = new Map<string, CentreTurn[]>()
  for (const turn of turns) {
    const plan = turn.plan
    const task = turn.review?.task
    let group: CentreTurn[] | undefined
    if (plan) {
      group = plans.get(plan.id) ?? (plan.after ? requests.get(plan.after) : undefined)
      if (group && !group.some(t => t.plan && t.revision === turn.revision)) group = undefined
    } else if (task?.kind === "recheck") {
      const original = requests.get(task.turn)
      if (original?.some(t => t.id === task.turn && t.revision === task.revision &&
        t.review?.findings.some(f => f.id === task.finding && f.edits[0]?.appliedRevision === turn.revision))) group = original
    }
    if (!group) {
      group = []
      groups.push(group)
    }
    group.push(turn)
    if (plan) plans.set(plan.id, group)
    requests.set(turn.id, group)
  }
  return groups
}

const key = (row: DocumentRef, id: string) => [row.projectId, row.contractId, id].join("/")

function receiptSteps(runs: CentreCall[], kind: Kind): Step[] {
  return runs.map(call => ({
    kind, time: call.createdAt, model: call.model, summary: "", pending: 0, accepted: 0, rejected: 0,
    needsInput: false, outdated: 0, findings: 0, calls: 1, ...costs([call]),
  }))
}

export function taskSnapshot({ turns, calls, cases = [] }: CentreSource, asOf = new Date().toISOString()): CentreSnapshot {
  const tasks: CentreTask[] = []
  const receipts = Map.groupBy(calls, c => key(c, c.simulation ?? c.id))
  const planCases = new Set(turns.filter(t => t.plan && kindOf(t) === "simulation").map(t => key(t, t.conversation + "/" + t.id)))
  const sessions = Map.groupBy(turns, t => key(t, t.conversation))
  for (const session of sessions.values()) {
    for (const group of threads(session)) {
      const first = group[0]
      const last = group.at(-1)!
      const plan = group.findLast(t => t.plan)?.plan
      const steps = group.map(turn => {
        const id = key(turn, turn.id)
        const runs = receipts.get(id) ?? []
        receipts.delete(id)
        return progress(turn, runs)
      })
      const decision = steps.find(s => s.pending || s.needsInput)
      const remaining = plan?.steps.slice(plan.stepIndex + 1) ?? []
      const old = last.revision !== last.head && !steps.some(s => s.applied === last.head)
      // An accepted correction may have a charged but missing recheck. Its
      // first recheck shares the finding ID. A manual retry has its own ID.
      const missing = group.flatMap(turn => (turn.review?.findings ?? [])
        .filter(f => f.edits[0]?.status === "accepted" && receipts.has(key(turn, f.id)))
        .map(f => ({ turn, finding: f.id })))
      const outstanding = missing.flatMap(({ turn, finding }) => {
        const id = key(turn, finding)
        const runs = receipts.get(id) ?? []
        receipts.delete(id)
        return receiptSteps(runs, "recheck")
      })
      const retry = missing.find(({ turn, finding }) => !group.some(record =>
        record.review?.task?.kind === "recheck" && record.review.task.finding === finding && record.review.task.turn === turn.id))
      // The approved plan reserves one identifier for its next step, even
      // when the author changes the kind of check. Use the metered purpose
      // until the actual result arrives. A live dispute has its own case.
      const next = plan?.next && key(first, plan.next)
      const continuing = next ? receipts.get(next) : undefined
      if (next && continuing?.length && !continuing[0].simulation) {
        outstanding.push(...receiptSteps(continuing, purpose(continuing[0].purpose)))
        receipts.delete(next)
      }
      steps.push(...outstanding)
      if (outstanding.length) steps.sort((a, b) => a.time.localeCompare(b.time))
      const status = decision ? "decision" : old ? "historical" : outstanding.some(step => step.openCalls) ?
        "reserved" : remaining.length || retry || continuing?.length ? "unfinished" : "completed"
      const total = (field: "pence" | "held" | "pending") => steps.reduce((sum, step) => sum + step[field], 0)
      tasks.push({
        ...documentRef(first), id: key(first, first.conversation + "/" + first.id), kind: first.plan ? "plan" : kindOf(first),
        conversation: first.conversation, session: first.session, time: steps.at(-1)!.time, status,
        target: decision?.turn ?? retry?.turn.id ?? last.id, title: brief(first.question, 150), steps, remaining,
        pending: total("pending"), pence: total("pence"), held: total("held"),
        openCalls: steps.reduce((n, step) => n + step.openCalls, 0),
        ...(remaining.length && plan?.revision === last.head && !continuing &&
          { forecast: plan.remainderPence }),
      })
    }
  }

  // A completed plan simulation already has a receipt in the transcript.
  // The private case remains the source while rounds are still underway.
  for (const run of cases) {
    const id = key(run, run.conversation + "/" + run.id)
    if (planCases.has(id)) continue
    const chargeId = key(run, run.id)
    const associated = receipts.get(chargeId) ?? []
    receipts.delete(chargeId)
    const totals = costs(associated)
    const time = associated.at(-1)?.createdAt ?? run.createdAt
    const status = run.stopped ? "stopped" : run.head !== run.revision ? "historical" :
      run.assessment ? "completed" : totals.openCalls ? "reserved" : "unfinished"
    tasks.push({
      ...documentRef(run), id, kind: "simulation", title: brief(run.issue, 150), status,
      session: run.session, conversation: run.conversation, simulation: run.id, time,
      arguments: { done: run.statements, total: run.rounds * 2 }, ...totals, remaining: [], pending: 0,
      steps: [{
        kind: "simulation", revision: run.revision, time, summary: brief(run.assessment ?? "", 420),
        pending: 0, accepted: 0, rejected: 0, needsInput: false, outdated: 0, findings: 0,
        model: [...new Set(associated.map(c => c.model))].join(" · "), calls: associated.length, ...totals,
      }],
    })
  }

  // A provider can settle before a reply arrives or even when it is withheld.
  // Never invent a conversation, result, approval or completion for such a call.
  for (const [id, runs] of receipts) {
    const first = runs[0]
    const totals = costs(runs)
    const kind = first.simulation ? "simulation" : purpose(first.purpose)
    tasks.push({
      ...documentRef(first), id, kind, title: "", time: runs.at(-1)!.createdAt, remaining: [], pending: 0,
      status: totals.openCalls ? "reserved" : "receipt", ...totals,
      steps: receiptSteps(runs, kind),
    })
  }
  tasks.sort((a, b) => taskStates.indexOf(a.status) - taskStates.indexOf(b.status) ||
    b.time.localeCompare(a.time) || a.id.localeCompare(b.id))
  const { pence, held } = costs(calls)
  return { asOf, tasks, pence, held }
}
