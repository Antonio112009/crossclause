// SPDX-License-Identifier: AGPL-3.0-only
import type { AttackProfile } from "./contract-attack.ts"
import type { ChatMessage, Conversation } from "./document-conversation.ts"
import type { ModelChatOptions, ModelResult, ReasoningDepth } from "./model-chat.ts"

export const planKinds = ["integrity", "scenarios", "review", "attack"] as const
export type PlanKind = typeof planKinds[number]
export type PlanTarget = Pick<ModelChatOptions, "organisationId" | "projectId" | "contractId">
export type PlannerRequest = {
  conversation: string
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
  route?: string
  depth?: ReasoningDepth
}
export type PlanRecord = {
  id: string
  stepIndex: number
  steps: PlanKind[]
  revision: number
  role: ReviewPlanRequest["role"]
  maxPence: number
  local?: { checked: number; attention: number }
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

export type PlanDispatch = { approval: string; index: number }
export type PlanCall = {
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
export type PlanStepQuote = { kind: PlanKind; maxPence: number; call?: PlanCall }
export type PlanPreview = {
  status: "preview"
  approval: string
  expires: string
  quotes: PlanStepQuote[]
  maxPence: number
  runPence?: number
}
export type PlanFailure = {
  status: Exclude<ModelResult["status"], "preview" | "answered"> | "invalid" | "empty" | "stale" | "order" | "invalidPlan"
  pence?: number
  index?: number
}
export type PlanResponse = PlanPreview | PlanFailure | { status: "completed"; conversation: Conversation; pence: number }
export type PlanAdvice = { kind: PlanKind; reason: string }
export type PlannerResponse = PlanFailure | (PlanCall & { status: "preview"; approval: string }) |
  { status: "planned"; steps: PlanAdvice[]; pence: number }
