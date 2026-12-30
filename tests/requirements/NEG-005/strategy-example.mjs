// SPDX-License-Identifier: AGPL-3.0-only
import { advice, change, returned } from "../NEG-002/advice.mjs"

export const counter = returned.replace("45", "35")
export const confirmed = advice[0].counter
export const point = {
  change, position: "counter", subject: "", reason: advice[0].replyReason, question: "", counter,
  concession: "us", agreed: "",
}
export const findings = [
  { item: 1, source: "client", status: "breach", rule: 1, round: 1, evidence: "45 days",
    risk: "The requested term exceeds the company maximum by fifteen days.",
    action: "Ask the client to keep the agreed payment timetable." },
  { item: 1, source: "position", status: "weaker", rule: 1, round: 1, evidence: "35 days",
    risk: "This concession would tie up working capital for another fortnight.",
    action: "Keep payment at 21 days and offer earlier invoice submission." },
  { item: 1, source: "reply", status: "weaker", rule: null, round: 1, evidence: "28 days",
    risk: "This letter grants an extra week despite staying within the limit.",
    action: "Check the proposed deadline before sending the letter." },
]
