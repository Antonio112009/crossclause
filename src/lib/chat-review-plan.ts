// SPDX-License-Identifier: AGPL-3.0-only
import type { AttackProfile } from "./contract-attack.ts"
import type { Conversation } from "./document-conversation.ts"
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
