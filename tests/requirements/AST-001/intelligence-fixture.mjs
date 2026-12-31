// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const description = "We supply services. Our customers must pay within 14 days of receipt and cannot withhold disputed amounts."
export const draft = {
  name: "Collection safeguards", contractType: "Services", role: "supplier", profile: "nonPayment",
  goal: "Check invoice deadlines and withholding rights.", steps: ["integrity", "review"], pause: "high",
  criteria: ["Payment is due within 14 days of receipt.", "The customer may not withhold disputed amounts."],
}
export const clauses = [
  { clause: "1", heading: "Invoices", text: "The buyer shall settle each bill within a fortnight of receipt." },
  { clause: "2", heading: "Schedule", text: "The buyer may take 30 days from receipt to pay each bill." },
]
const evidence = clauses.map(({ clause, text }) => ({ clause, quote: text }))
export const matches = [{
  candidate: 1, reason: "The bill settlement period calls for an invoice deadline check.", evidence: [evidence[0]],
}]
export const findings = [
  { criterion: 1, verdict: "conflict", severity: "high", reason: "The schedule allows longer than a fortnight to pay.",
    next: "Agree one payment period for both provisions.", evidence },
  { criterion: 2, verdict: "missing", severity: "medium", reason: "The terms are silent on withholding.",
    next: "Specify whether a dispute permits delayed payment.", evidence: [] },
]

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const allowed = request.method === "POST" && request.url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-intelligence-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify(payload) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const data = JSON.parse(payload.input)
  const answer = data.description ? draft : data.candidates ? { matches } : { findings }
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 950, output_tokens: 410 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
}
