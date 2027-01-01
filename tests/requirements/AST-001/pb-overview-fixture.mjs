// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const requirement = "The client must pay invoices within 14 days of receipt."
export const invoice = "Payment of the service fee is due within 14 days of receipt."
export const extension = invoice.replace("14 days", "30 days")
export const freight = "The carrier must receive payment within 14 days of receipt."
export const issue = "The longer payment period delays collection."
export const proposal = {
  summary: "Restore the original payment window.",
  edits: [{ clause: "1", criteria: [1], original: extension, replacement: invoice,
    reason: "The supplier waits longer for payment.", expectedEffect: "The invoice becomes payable sooner." }],
}
export function assessment(quote) {
  const delayed = quote === extension
  return { findings: [{ criterion: 1, verdict: delayed ? "conflict" : "supported", severity: delayed ? "high" : "none",
    reason: delayed ? issue : "The deadline is within the agreed period.",
    next: delayed ? "Shorten the payment period." : "Retain these terms.", evidence: [{ clause: "1", quote }] }] }
}

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const allowed = request.method === "POST" && request.url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-overview-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify(payload) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const body = JSON.parse(payload.input)
  const answer = typeof body.criteria[0] === "string" ? assessment(body.clauses[0].text) : proposal
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 960, output_tokens: 410 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
}
