// SPDX-License-Identifier: AGPL-3.0-only
export const terms = [
  "The client must pay within 14 days of receiving the invoice.",
  "Total liability is limited to the fees paid.",
  "Either party may terminate on written notice.",
]
export const returned = "The client must pay within 45 days of receiving the invoice."
export const change = { clause: "1", kind: "replace", uncertain: false, incoming: returned }
export const omission = { clause: "2", kind: "omit", uncertain: true, incoming: "" }

export const advice = [
  { item: 1, clause: "1", severity: "medium",
    purpose: "Keep invoices on a short cycle.", rationale: "The buyer may need a longer approval cycle.",
    ourRisk: "Private liquidity concern for the supplier.", theirRisk: "A longer period can raise the price.",
    question: "Could you confirm the approval timetable?",
    replyReason: "We need predictable receipts to resource the work.",
    counter: "The client must pay within 21 days of receiving the invoice." },
  { item: 2, clause: "2", severity: "high",
    purpose: "Limit exposure.", rationale: "The client may be concerned about under-recovery.",
    ourRisk: "A cap may have been removed.", theirRisk: "Uncertainty can delay delivery.",
    question: "Did you intend to remove the cap?",
    replyReason: "The agreed fee reflects a defined allocation of risk.",
    counter: "Total liability is limited to fees payable under this agreement." },
]
