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

export const inspectionPeriodQuestion = "payment-inspection-period"

const acceptanceClause = { clause: "Acceptance", otherClauseTitles: ["Delivery and acceptance", "Testing and acceptance"] }
export const acceptancePaymentQuestions: readonly StarterQuestion[] = [
  { ...acceptanceClause, id: inspectionPeriodQuestion, material: true,
    text: "How long does the client have to inspect the work?",
    reason: "When payment follows acceptance, the inspection window affects when payment becomes due." },
  { ...acceptanceClause, id: "payment-inspection-no-response", material: true,
    text: "What should happen if the client gives no response before the inspection period ends?",
    reason: "Agree whether silence should count as acceptance, trigger a reminder or keep acceptance open." },
  { ...acceptanceClause, id: "payment-inspection-start",
    text: "What starts the inspection period and how will the parties prove it?",
    reason: "Identify the triggering event and its evidence so both parties can establish when the window starts." },
]

const prepaidExitQuestion: StarterQuestion = {
  id: "payment-prepaid-early-exit", material: true, clause: "Termination",
  otherClauseTitles: ["Early termination", "Term and termination", "Exit", "Agreement and termination date"],
  text: "If the agreement ends before delivery, how should the parties account for the advance payment?",
  reason: "Agree how to charge for completed work and what happens to any remaining prepaid balance.",
}

export const conditionalPaymentQuestions = [...acceptancePaymentQuestions, prepaidExitQuestion]

export function contractDraftingQuestions(
  starterId: string | null, starterVersion: number | null, paymentTiming?: string | null,
): readonly StarterQuestion[] {
  const base = starterId === null && starterVersion === null
    ? generalDraftingQuestions
    : findStarterVersion(starterId, starterVersion)?.questions ?? []
  if (paymentTiming === "after-acceptance") return [...acceptancePaymentQuestions, ...base]
  if (paymentTiming === "full-prepayment") return [prepaidExitQuestion, ...base]
  return base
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
  needsReview: boolean
}

export type InspectionScheduleSource = {
  id: string
  title: string
  snapshot: string
  revision: number
  value: string
  href: string
}

export type DraftingGuidance = {
  preferenceKey: string
  questions: readonly StarterQuestion[]
  decisions: readonly DraftingDecision[]
  inspectionSources?: { agreementRevision: number; sources: InspectionScheduleSource[] }
  actions?: Record<string, (previous: string | null, form: FormData) => Promise<string | null>>
}

export function isDraftingDecisionState(value: unknown): value is DraftingDecisionState {
  return typeof value === "string" && Object.hasOwn(draftingDecisionLabels, value)
}

export function draftingQuestions(questions: readonly StarterQuestion[], draft: OrderedDraft, active: ClauseId) {
  const ranked = questions.map(question => {
    const matches = draft.order.filter(clause => {
      const initialTitle = draft.clauses[clause].attrs?.originalTitle ?? targetTitle(clause, draft.clauses)
      return initialTitle === question.clause || question.otherClauseTitles?.includes(initialTitle)
    })
    const target = matches.length === 1 ? matches[0] : undefined
    return { ...question, target, heading: target ? targetTitle(target, draft.clauses) : question.clause }
  })
  return [
    ...ranked.filter(question => question.target === active),
    ...ranked.filter(question => question.target !== active),
  ]
}
