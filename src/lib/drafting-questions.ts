// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import { draftingBriefFields, draftingBriefFieldState, type DraftingBrief, type DraftingBriefField } from "./drafting-brief.ts"
import { findStarterVersion, type StarterQuestion } from "./starter-templates.ts"

const acceptanceClause = {
  clause: "Acceptance",
  otherClauseTitles: ["Delivery and acceptance", "Testing and acceptance", "Приёмка", "Приемка", "Сдача и приёмка"],
}

const generalDraftingQuestions = [
  { id: "general-agreed-scope", clause: "Scope", material: true,
    otherClauseTitles: ["Scope of services", "Объём работ", "Объем работ", "Предмет договора"],
    text: "What have the parties agreed to deliver?", reason: "Describe the work and its limits so both parties can identify what is included." },
  { ...acceptanceClause, id: "general-completion-evidence", material: true,
    text: "How will the parties show the work is complete?", reason: "Agree the evidence and who checks it so completion can be confirmed." },
  { id: "general-missed-deadline", clause: "Delays",
    otherClauseTitles: ["Missed deadlines", "Просрочка", "Нарушение сроков"],
    text: "What should happen if a deadline is missed?", reason: "Agree how each party gives notice and what happens to dependent dates or payments." },
] as const satisfies readonly StarterQuestion[]

export const inspectionPeriodQuestion = "payment-inspection-period"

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
  otherClauseTitles: ["Early termination", "Term and termination", "Exit", "Agreement and termination date",
    "Расторжение", "Досрочное расторжение", "Срок и расторжение"],
  text: "If the agreement ends before delivery, how should the parties account for the advance payment?",
  reason: "Agree how to charge for completed work and what happens to any remaining prepaid balance.",
}

type DraftingQuestion = StarterQuestion & {
  deepReview?: "precedence" | "support"
  paymentPreparation?: "basis" | "currency"
  projectTemplateField?: DraftingBriefField
  roleSpecific?: true
}

export const projectTemplateDraftingQuestions = draftingBriefFields.map(({ name, label }) => ({
  id: `template-input-${name.toLowerCase()}`, clause: label, material: true, projectTemplateField: name,
  text: `Confirm the required drafting brief field “${label}”.`,
  reason: "The project template requires this input. Record the agreed value in the drafting brief so it is available for review.",
} satisfies DraftingQuestion))

const feesClause = {
  clause: "Fees and payment",
  otherClauseTitles: ["Fees", "Payment", "Payment terms", "Price and payment", "Оплата", "Условия оплаты", "Стоимость и порядок оплаты"],
}
const paymentBasisQuestion: DraftingQuestion = {
  ...feesClause, id: "payment-preparation-basis", material: true, paymentPreparation: "basis",
  text: "What amount will the parties pay, or how will they calculate it?",
  reason: "Confirm a fixed fee, a rate or another basis so both parties can identify the amount due.",
}
const paymentCurrencyQuestion: DraftingQuestion = {
  ...feesClause, id: "payment-preparation-currency", material: true, paymentPreparation: "currency",
  text: "Which currency will the parties use for payment?",
  reason: "Confirm the currency so both parties can interpret the agreed amounts and invoice on the same basis.",
}

function questionForPaymentPreparation(brief: DraftingBrief, required: readonly DraftingBriefField[]) {
  if (!brief.paymentTiming) return
  const basis = draftingBriefFieldState(brief, "paymentBasis")
  const currency = draftingBriefFieldState(brief, "paymentCurrency")
  if (basis === "open" && currency === "recorded" && !required.includes("paymentBasis")) return paymentBasisQuestion
  if (currency === "open" && basis === "recorded" && !required.includes("paymentCurrency")) return paymentCurrencyQuestion
}

type QuestionCatalogue = { (key: string): string; has(key: string): boolean }

export function draftingQuestionCopy(question: DraftingQuestion, field: "text" | "reason", translate: (key: string) => string,
  catalogue?: QuestionCatalogue) {
  if (question.projectTemplateField) return translate(field === "text"
    ? `templateInput.questions.${question.projectTemplateField}` : "templateInput.reason")
  if (question.deepReview) return translate(`deepReview.${question.deepReview}.${field}`)
  if (question.paymentPreparation) return translate(`paymentPreparation.${question.paymentPreparation}.${field}`)
  const entry = question.id === "change-authority" && question.clause === changeControlClause.clause ? "work-change-authority" : question.id
  const key = `${entry}.${field}`
  return catalogue?.has(key) ? catalogue(key) : question[field]
}

const changeControlClause = {
  clause: "Change control",
  otherClauseTitles: ["Changes", "Change requests", "Scope changes", "Порядок изменений", "Согласование изменений"],
}
const customerChangeQuestion: DraftingQuestion = {
  ...changeControlClause, id: "customer-change-authorisation", material: true, roleSpecific: true,
  text: "Who must authorise an increase in scope or price before the extra work starts?",
  reason: "Agree who can approve the change and how the customer will receive the revised scope and cost.",
}
const supplierChangeQuestion: DraftingQuestion = {
  ...changeControlClause, id: "supplier-change-approval", material: true, roleSpecific: true,
  text: "How will you record approval of the revised price and timetable before starting extra work?",
  reason: "Agree how the supplier can show that the customer accepted the new price and deadlines.",
}

export const conditionalDraftingQuestions: readonly DraftingQuestion[] = [
  ...acceptancePaymentQuestions, prepaidExitQuestion, paymentBasisQuestion, paymentCurrencyQuestion,
  customerChangeQuestion, supplierChangeQuestion,
]

function questionForRole(role?: string) {
  switch (role?.trim().toLowerCase()) {
    case "customer": case "client": case "buyer": case "заказчик": case "клиент": case "покупатель":
      return customerChangeQuestion
    case "supplier": case "provider": case "service provider": case "поставщик": case "исполнитель":
      return supplierChangeQuestion
  }
}

export const schedulePrecedenceQuestion = "deep-schedule-precedence"

export const deepDraftingQuestions: readonly DraftingQuestion[] = [
  { id: schedulePrecedenceQuestion, deepReview: "precedence", clause: "Order of precedence",
    otherClauseTitles: ["Precedence", "Schedules", "Interpretation"],
    text: "What should happen if the agreement and a schedule give different instructions?",
    reason: "Agree which provision takes priority and how to record any intended exception." },
  { id: "deep-post-delivery-support", deepReview: "support", clause: "Support",
    otherClauseTitles: ["Post-delivery support", "Service levels", "Handover", "Maintenance and support"],
    text: "Who will handle problems found after the work is accepted?",
    reason: "Agree how to report a problem, who responds and when support ends." },
]

export function contractDraftingQuestions(
  starterId: string | null, starterVersion: number | null,
  brief: DraftingBrief = {},
  { deepReview = false, requiredFields = [] }: { deepReview?: boolean; requiredFields?: readonly DraftingBriefField[] } = {},
): readonly DraftingQuestion[] {
  const base = starterId === null && starterVersion === null
    ? generalDraftingQuestions
    : findStarterVersion(starterId, starterVersion)?.questions ?? []
  const paymentQuestions = brief.paymentTiming === "after-acceptance" ? acceptancePaymentQuestions
    : brief.paymentTiming === "full-prepayment" ? [prepaidExitQuestion] : []
  const requiredQuestions = projectTemplateDraftingQuestions.filter(({ projectTemplateField }) =>
    requiredFields.includes(projectTemplateField) &&
    draftingBriefFieldState(brief, projectTemplateField) === "open")
  const preparationQuestion = questionForPaymentPreparation(brief, requiredFields)
  const roleQuestion = questionForRole(brief.ourRole)
  return [...requiredQuestions, ...(preparationQuestion ? [preparationQuestion] : []), ...paymentQuestions,
    ...(roleQuestion ? [roleQuestion] : []), ...base, ...(deepReview ? deepDraftingQuestions : [])]
}

export function savedDraftingQuestions(contract: {
  starterId: string | null
  starterVersion: number | null
  draftingBrief: DraftingBrief
  requiredTemplateFields: readonly DraftingBriefField[]
}) {
  return contractDraftingQuestions(contract.starterId, contract.starterVersion, contract.draftingBrief, {
    deepReview: true, requiredFields: contract.requiredTemplateFields,
  })
}

const draftingDecisionStates = ["answered", "deferred", "inapplicable", "reopened"] as const

export type DraftingDecisionState = typeof draftingDecisionStates[number]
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

export type DraftingScheduleSource = {
  id: string
  title: string
  snapshot: string
  revision: number
  href: string
}

export type InspectionScheduleSource = DraftingScheduleSource & { value: string }

export type DraftingScheduleEvidence = {
  agreementRevision: number
  schedules: DraftingScheduleSource[]
  inspectionSources: InspectionScheduleSource[]
}

export type DraftingGuidance = {
  preferenceKey: string
  questions: readonly DraftingQuestion[]
  decisions: readonly DraftingDecision[]
  scheduleEvidence?: DraftingScheduleEvidence
  unsettledAnswers?: Record<string, JSONContent>
  actions?: Record<string, (previous: string | null, form: FormData) => Promise<string | null>>
}

export function draftingQuestionIsOpen(decision: Pick<DraftingDecision, "state" | "needsReview"> | undefined) {
  return !decision || decision.state === "reopened" || decision.needsReview
}

export function isDraftingDecisionState(value: unknown): value is DraftingDecisionState {
  return draftingDecisionStates.some(state => state === value)
}

function normaliseQuestionHeading(heading: string) {
  return heading.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase()
}

export function draftingQuestions(questions: readonly DraftingQuestion[], draft: OrderedDraft, active: ClauseId) {
  const outline = draft.order.map(clause => {
    const title = targetTitle(clause, draft.clauses)
    const original = draft.clauses[clause].attrs?.originalTitle ?? ""
    return { clause, title, current: normaliseQuestionHeading(title), original: normaliseQuestionHeading(original) }
  })
  const ranked = questions.map(question => {
    if (question.projectTemplateField) return { ...question, target: undefined, heading: question.clause }
    const headings = new Set([question.clause, ...(question.otherClauseTitles ?? [])].map(normaliseQuestionHeading))
    const matches = outline.filter(item => headings.has(item.current) || headings.has(item.original))
    const match = matches.length === 1 ? matches[0] : undefined
    return { ...question, target: match?.clause, heading: match?.title ?? question.clause }
  })
  return [
    ...ranked.filter(question => question.target === active),
    ...ranked.filter(question => question.target !== active),
  ]
}

type WorkspaceDecision = { question: string; state: string; needsReview: boolean }

export function openWorkspaceDraftingQuestions(
  questions: readonly DraftingQuestion[], decisions: readonly WorkspaceDecision[],
) {
  const latest = new Map(decisions.map(decision => [decision.question, decision]))
  return questions.flatMap(question => {
    const decision = latest.get(question.id)
    if (question.deepReview && !decision) return []
    if (decision && decision.state !== "reopened" && !decision.needsReview) return []
    return [{ ...question, needsReview: decision?.needsReview ?? false }]
  })
}
