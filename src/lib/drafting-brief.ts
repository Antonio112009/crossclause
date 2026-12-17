// SPDX-License-Identifier: AGPL-3.0-only
export const draftingRoleLimit = 120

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
  { name: "paymentCurrency", label: "Currency", limit: 120, hint: "Record the currency, currencies or that none applies." },
  { name: "commercialDates", label: "Key commercial dates or triggers", limit: 300, hint: "Record dates or triggers for delivery, payment or renewal." },
  { name: "agreedTerms", label: "Agreed terms", limit: 500, hint: "Summarise the commercial terms both parties have agreed." },
] as const

export const draftingBriefFields = [...draftingContextFields, ...contractPreparationFields] as const

type BriefField = typeof draftingBriefFields[number]["name"]
export type DraftingBrief = Partial<Record<BriefField, string>>

export function parseDraftingBrief(value: unknown): DraftingBrief | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const brief: DraftingBrief = {}
  const input = value as Record<string, unknown>
  for (const { name, limit } of draftingBriefFields) {
    const raw = input[name]
    if (raw === undefined) continue
    if (typeof raw !== "string" || /[\0\r\n]/.test(raw)) return undefined
    const text = raw.trim()
    if (text.length > limit) return undefined
    if (text) brief[name] = text
  }
  return brief
}
