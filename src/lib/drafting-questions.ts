// SPDX-License-Identifier: AGPL-3.0-only
import { targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import type { StarterQuestion } from "./starter-templates.ts"

export const draftingDecisionLabels = {
  answered: "Answered",
  deferred: "Deferred",
  inapplicable: "Inapplicable",
  reopened: "Reopened",
} as const

export type DraftingDecisionState = keyof typeof draftingDecisionLabels
export type DraftingDecision = {
  id: string
  question: string
  state: DraftingDecisionState
  revision: number
  clause: ClauseId | null
  body: string | null
  author: string
  recordedAt: string
}

export type DraftingGuidance = {
  preferenceKey: string
  questions: readonly StarterQuestion[]
  decisions: readonly DraftingDecision[]
  actions?: Record<string, (previous: string | null, form: FormData) => Promise<string | null>>
}

export function isDraftingDecisionState(value: unknown): value is DraftingDecisionState {
  return typeof value === "string" && Object.hasOwn(draftingDecisionLabels, value)
}

export function draftingQuestions(questions: readonly StarterQuestion[], draft: OrderedDraft, active: ClauseId) {
  const ranked = questions.map(question => {
    const matches = draft.order.filter(clause => targetTitle(clause, draft.clauses) === question.clause)
    return { ...question, target: matches.length === 1 ? matches[0] : undefined }
  })
  const first = ranked.find(question => question.target === active)
  return first ? [first, ...ranked.filter(question => question !== first)] : ranked
}
