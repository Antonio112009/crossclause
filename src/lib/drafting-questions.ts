// SPDX-License-Identifier: AGPL-3.0-only
import { targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import { findStarterVersion, type StarterQuestion } from "./starter-templates.ts"

const generalDraftingQuestions = [
  { id: "general-agreed-scope", clause: "Scope", material: true,
    text: "What have the parties agreed to deliver?", reason: "Describe the work and its limits so both parties can identify what is included." },
  { id: "general-completion-evidence", clause: "Acceptance", material: true,
    text: "How will the parties show the work is complete?", reason: "Agree the evidence and who checks it so completion can be confirmed." },
  { id: "general-missed-deadline", clause: "Delays",
    text: "What should happen if a deadline is missed?", reason: "Agree how each party gives notice and what happens to dependent dates or payments." },
] as const satisfies readonly StarterQuestion[]

export function contractDraftingQuestions(starterId: string | null, starterVersion: number | null): readonly StarterQuestion[] {
  if (starterId === null && starterVersion === null) return generalDraftingQuestions
  return findStarterVersion(starterId, starterVersion)?.questions ?? []
}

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
    const matches = draft.order.filter(clause => {
      const initialTitle = draft.clauses[clause].attrs?.originalTitle ?? targetTitle(clause, draft.clauses)
      return initialTitle === question.clause
    })
    const target = matches.length === 1 ? matches[0] : undefined
    return { ...question, target, heading: target ? targetTitle(target, draft.clauses) : question.clause }
  })
  const first = ranked.find(question => question.target === active)
  return first ? [first, ...ranked.filter(question => question !== first)] : ranked
}
