// SPDX-License-Identifier: AGPL-3.0-only
export const draftingRoleLimit = 120

export const paymentTimings = {
  "after-acceptance": "After acceptance",
  "full-prepayment": "Full prepayment",
  other: "Other agreed timing",
} as const

function isPaymentTiming(value: string): value is keyof typeof paymentTimings {
  return Object.hasOwn(paymentTimings, value)
}

export const draftingContextFields = [
  { name: "ourParty", label: "Our party", limit: 200 },
  { name: "otherParty", label: "Other party", limit: 200 },
  { name: "ourRole", label: "Our party’s role", limit: draftingRoleLimit },
  { name: "transactionType", label: "Transaction type", limit: 160 },
  { name: "documentLanguage", label: "Document language", limit: 80 },
  { name: "disputeForum", label: "Dispute forum or process", limit: 240 },
] as const

export const contractPreparationFields = [
  { name: "paymentBasis", label: "Payment amounts or basis", limit: 240, hint: "Record the amounts, rate, cap or that no fee applies." },
  { name: "paymentTiming", label: "When payment is due", limit: 24,
    hint: "Record the agreed timing to guide questions about acceptance and payment." },
  { name: "paymentCurrency", label: "Currency", limit: 120, hint: "Record the currency, currencies or that none applies." },
  { name: "commercialDates", label: "Key commercial dates or triggers", limit: 300, hint: "Record dates or triggers for delivery, payment or renewal." },
  { name: "agreedTerms", label: "Agreed terms", limit: 500, hint: "Summarise the commercial terms both parties have agreed." },
] as const

export const draftingBriefFields = [...draftingContextFields, ...contractPreparationFields] as const

export type DraftingBriefField = typeof draftingBriefFields[number]["name"]
const inapplicableFields = contractPreparationFields.map(field => field.name).filter(name => name !== "paymentTiming")
export type InapplicableBriefField = typeof inapplicableFields[number]
export type DraftingBrief = Partial<Record<DraftingBriefField, string>> & { notApplicable?: InapplicableBriefField[] }

export const draftingBriefStateLabels = { open: "Open", recorded: "Recorded", inapplicable: "Not applicable" } as const

export function draftingBriefFieldState(brief: DraftingBrief, name: DraftingBriefField) {
  if (brief.notApplicable?.some(field => field === name)) return "inapplicable"
  return brief[name] ? "recorded" : "open"
}

export function draftingBriefValue(brief: DraftingBrief, name: DraftingBriefField) {
  if (draftingBriefFieldState(brief, name) === "inapplicable") return "Not applicable"
  const value = brief[name]
  return name === "paymentTiming" && value && isPaymentTiming(value) ? paymentTimings[value] : value
}

export function parseDraftingBrief(value: unknown): DraftingBrief | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const brief: DraftingBrief = {}
  const input = value as Record<string, unknown>
  for (const { name, limit } of draftingBriefFields) {
    const raw = input[name]
    if (raw === undefined) continue
    if (typeof raw !== "string" || /[\0\r\n]/.test(raw)) return undefined
    const text = raw.trim()
    if (text.length > limit || (name === "paymentTiming" && text && !isPaymentTiming(text))) return undefined
    if (text) brief[name] = text
  }
  if (input.notApplicable !== undefined) {
    if (!Array.isArray(input.notApplicable)) return undefined
    const markers = new Set(input.notApplicable)
    const fields = inapplicableFields.filter(name => markers.has(name))
    if (fields.length !== markers.size || fields.some(name => brief[name])) return undefined
    if (fields.length) brief.notApplicable = fields
  }
  return brief
}
