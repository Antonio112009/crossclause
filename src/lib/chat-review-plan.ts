// SPDX-License-Identifier: AGPL-3.0-only
import type { TestRef } from "./contract-tests.ts"
import type { ResearchSnapshot, ResearchTopic } from "./legal-research.ts"
import type { PlanNegotiationInput } from "./plan-negotiation.ts"
import type { NegotiationFinding } from "./negotiation.ts"
import type { PlanSimulationStage } from "./plan-simulation.ts"
import type { Dispatch } from "./simulation.ts"
import type { AttackProfile } from "./contract-attack.ts"
import type { ChatMessage, Conversation } from "./document-conversation.ts"
import type { ModelChatOptions, ModelResult, ReasoningDepth } from "./model-chat.ts"

export const basicChecks = ["integrity", "scenarios", "review", "attack"] as const
export const specialistChecks = ["memory", "research", "simulation", "negotiation"] as const
export const planKinds = [...basicChecks, ...specialistChecks] as const
export type PlanKind = typeof planKinds[number]
export type PlanTarget = Pick<ModelChatOptions, "organisationId" | "projectId" | "contractId">
export type PlannerRequest = {
  conversation: string
  after?: string
  revision: number
  goal: string
  locale: "en-GB" | "ru"
  route: string
  depth: ReasoningDepth
}
export type ReviewPlanRequest = Omit<PlannerRequest, "route" | "depth"> & {
  steps: PlanKind[]
  role: "supplier" | "client"
  profile: AttackProfile
  memory?: TestRef[]
  negotiation?: PlanNegotiationInput
  issue?: string
  research?: { clause: string; topic: ResearchTopic; route: string; depth: ReasoningDepth }
  route?: string
  depth?: ReasoningDepth
}
export type PlanRecord = {
  id: string
  /** Previous plan's last completed request. Omitted on an initial review. */
  after?: string
  next?: string
  remainderPence?: number
  stepIndex: number
  steps: PlanKind[]
  revision: number
  role: ReviewPlanRequest["role"]
  maxPence: number
  local?: { checked: number; attention: number }
  chargedPence?: number
}
const severity = { high: 0, medium: 1, low: 2 }

// Only collapse corroborating reports in the summary. Keep the original turns,
// disputes and edit decisions separate, even if the evidence is identical.
export function reviewPriorities(group: ChatMessage[]) {
  const entries = group.flatMap(message => (message.review?.findings ?? []).map(finding => ({ finding, message })))
    .sort((a, b) => severity[a.finding.severity] - severity[b.finding.severity])
  const buckets = Map.groupBy(entries, ({ finding }) => {
    const citations = finding.evidence.map(item => JSON.stringify([item.revision, item.clause, item.quote])).sort()
    return JSON.stringify([finding.kind, finding.title, finding.risk, finding.question, citations])
  })
  const decisions = Array.from(buckets.values()).flatMap(items => {
    const pending = items.find(({ finding }) => !finding.edits.length || finding.edits.some(edit => edit.status === "pending"))
    if (!pending) return []
    return [{ ...pending, sources: [...new Set(items.map(item => item.message))] }]
  }).sort((a, b) => severity[a.finding.severity] - severity[b.finding.severity])
  return { count: buckets.size, decisions }
}

export type PlanDispatch = { approval: string; index: number; stageApproval?: string; snapshot?: ResearchSnapshot }
export type PlanCall = {
  wholeSelection?: true
  provider: string
  model: string
  origin: string
  depth: ReasoningDepth
  retentionDays: number
  bytes: number
  input: string
  instructions: string
  maxPence: number
}
export type PlanStepQuote = { kind: PlanKind; maxPence: number; call?: PlanCall; calls?: Dispatch[]; snapshot?: ResearchSnapshot }
export type PlanPreview = {
  status: "preview"
  id: string
  priorPence?: number
  approval: string
  expires: string
  quotes: PlanStepQuote[]
  maxPence: number
  runPence?: number
}
export type PlanFailure = {
  status: Exclude<ModelResult["status"], "preview" | "answered"> | "invalid" | "empty" | "stale" | "order" | "invalidPlan" | "busy"
  pence?: number
  index?: number
}
export type PlanResponse = PlanPreview | PlanFailure | PlanSimulationStage |
  { status: "completed"; conversation: Conversation; pence: number; negotiation?: NegotiationFinding }
export type PlanAdvice = { kind: PlanKind; reason: string }
export type PlannerResponse = PlanFailure | (PlanCall & { status: "preview"; approval: string }) |
  { status: "planned"; steps: PlanAdvice[]; pence: number }
