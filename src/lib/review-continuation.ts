// SPDX-License-Identifier: AGPL-3.0-only
import { adaptiveAdvice, excludedChecks, type AdaptiveAdvice } from "./adaptive-review.ts"
import { type PlanKind, type PlanRecord } from "./chat-review-plan.ts"
import type { ChatMessage } from "./document-conversation.ts"
import { governingLaws } from "./governing-law.ts"
import type { ConfirmedDraft } from "./draft-save.ts"
import { modelFor, type ModelChatOptions } from "./model-chat.ts"

export const checkOf = (message: ChatMessage) => message.plan!.steps[message.plan!.stepIndex]
export const chargeOf = (message: ChatMessage) => message.usage?.pence ?? message.plan?.chargedPence ?? 0

// A replacement plan refers to the last completed request, not to a position
// in the visible chat. Searching or interleaving ordinary turns preserves the link.
export function reviewGroups(messages: ChatMessage[]) {
  const byRequest = new Map<string, ChatMessage[]>()
  const groups = new Map<string, ChatMessage[]>()
  for (let i = 1; i < messages.length; i += 2) {
    const answer = messages[i]
    const plan = answer.plan
    if (!plan) continue
    const group = groups.get(plan.id) ?? (plan.after ? byRequest.get(plan.after) : undefined) ?? []
    group.push(answer)
    groups.set(plan.id, group)
    byRequest.set(messages[i - 1].id, group)
  }
  return groups
}

export function catalogue(document: ConfirmedDraft, options: ModelChatOptions | undefined,
  memory: boolean, negotiation: boolean) {
  const kinds: PlanKind[] = ["integrity", "scenarios"]
  if (memory) kinds.push("memory")
  const { assessment, execution } = document.reviewDates ?? {}
  const lawReady = document.governingLaw === governingLaws.EW && !!execution && !!assessment &&
    assessment <= new Date().toISOString().slice(0, 10)
  const models = (purpose: "review" | "drafting") => options?.models.filter(item =>
    item.id === modelFor(purpose, options.routes) || options.routes?.choices?.includes(item.id)) ?? []
  const review = models("review")
  const drafting = models("drafting")
  const researchRestricted = !!options?.research && document.draft.order.length === 1 && !options.fields.includes("document")
  if (options?.fields.includes("question")) {
    if (options.purposes.includes("review") && options.fields.includes("document") && review.length) {
      kinds.push("review", "attack")
      if (options.simulation) kinds.push("simulation")
      if (negotiation && options.purposes.includes("drafting")) kinds.push("negotiation")
    }
    if (lawReady && options.research && !researchRestricted && drafting.length) kinds.push("research")
  }
  return { kinds, lawReady, researchRestricted, review, drafting }
}

export type ReviewCheckpoint = {
  after: string
  goal: string
  latest: PlanRecord
  completed: PlanKind[]
  pending: PlanKind[]
  spent: number
  offers: AdaptiveAdvice[]
  labels: Map<string, string>
}
export type RevisionChoice = { previous: ReviewCheckpoint; add?: AdaptiveAdvice }

// Suggestions are local. Only the server can resolve a checkpoint for a new
// quote or decide how much of the run limit the author has already used.
export function checkpoint(messages: ChatMessage[], revision: number, available: PlanKind[],
  locale: "ru" | "en-GB", groups = reviewGroups(messages)): ReviewCheckpoint | undefined {
  const last = messages.findLastIndex(item => !!item.plan)
  const latest = messages[last]?.plan
  if (!latest || latest.revision !== revision || last < 1) return
  const group = groups.get(latest.id)
  if (!group?.length) return
  const completed = group.map(checkOf)
  const pending = latest.steps.slice(latest.stepIndex + 1)
  const { id: after, text: goal } = messages[last - 1]
  const excluded = excludedChecks(goal)
  const allowed = available.filter(kind => !excluded.includes(kind))
  if (!allowed.some(kind => !completed.includes(kind))) return
  // Clause labels stay in the current view. They are never added to the
  // planning goal, estimates or the follow-up request.
  const labels = new Map<string, string>()
  for (const message of group) {
    for (const passage of message.passages ?? []) labels.set(passage.clause, passage.label)
    for (const finding of message.review?.findings ?? []) {
      for (const item of finding.evidence) labels.set(item.clause, item.label)
    }
  }
  return { after, latest, goal, completed, pending, spent: group.reduce((total, entry) => total + chargeOf(entry), 0),
    offers: adaptiveAdvice(group, pending, allowed, locale, goal), labels }
}

export function continuedSteps(previous: ReviewCheckpoint, available: PlanKind[], additions: PlanKind[]) {
  return [...new Set([...previous.pending, ...additions])].filter(kind =>
    available.includes(kind) && !previous.completed.includes(kind))
}
