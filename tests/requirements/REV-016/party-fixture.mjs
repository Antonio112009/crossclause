// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".party-check"
export const before = "Payment is due within 14 days of delivery."
export const after = "Payment is due within 60 days of delivery."
export const reason = "The payment window increases by 46 days."

// Match the isolated browser server only. There is no live model in this fixture.
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-party-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    const key = JSON.parse(payload.input).after.find(row => row.text === after).key
    const answer = { summary: "Payment may arrive later.", findings: [{
      change: "weaker", reason, company: "The supplier has to fund two payroll cycles.",
      client: "The client retains cash for longer.", next: "Would a deposit cover the first month?",
      evidence: [{ side: "before", key, quote: before }, { side: "after", key, quote: after }],
    }] }
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 520, output_tokens: 180 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
  }
}
