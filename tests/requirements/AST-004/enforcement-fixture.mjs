// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const criteria = [
  "Payment must be due within 14 days of receipt.",
  "The customer must provide evidence of insurance.",
]
export const clauses = [
  { clause: "1", heading: "Invoices", text: "The Client must settle the invoice within 30 days of receipt." },
  { clause: "2", heading: "Schedule", text: "The Client has 21 days from receipt to settle the invoice." },
  { clause: "3", heading: "Delivery", text: "The supplier must deliver to the main entrance." },
]
export const proposal = {
  summary: "Use a single payment period across the agreement.",
  edits: [
    { clause: "1", criteria: [1], original: "within 30 days", replacement: "within 14 days",
      reason: "The invoice allows excess time.", expectedEffect: "The supplier can seek payment sooner." },
    { clause: "2", criteria: [1], original: "21 days from receipt", replacement: "14 days from receipt",
      reason: "The schedule sets a different payment window.", expectedEffect: "The schedule matches the revised invoice." },
  ],
}
export const revised = clauses.map(item => {
  const edit = proposal.edits.find(candidate => candidate.clause === item.clause)
  return edit ? { ...item, text: item.text.replace(edit.original, edit.replacement) } : item
})

export function assess(saved) {
  const evidence = saved.slice(0, 2).map(({ clause, text }) => ({ clause, quote: text }))
  const fixed = evidence.every(item => item.quote.includes("14 days"))
  return { findings: [
    { criterion: 1, evidence, verdict: fixed ? "supported" : "conflict", severity: fixed ? "none" : "high",
      reason: fixed ? "Both deadlines now agree." : "Neither deadline matches the required period.",
      next: fixed ? "Retain these terms." : "Align both payment terms." },
    { criterion: 2, evidence: [], verdict: "missing", severity: "medium",
      reason: "No evidence of insurance is required.", next: "Ask the customer for a certificate." },
  ] }
}

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const allowed = request.method === "POST" && request.url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-enforcement-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify(payload) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const body = JSON.parse(payload.input)
  const answer = typeof body.criteria[0] === "string" ? assess(body.clauses) : proposal
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 960, output_tokens: 410 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
}
