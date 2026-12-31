// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".wording-trial"
export const original = "The supplier must deliver the brochures within 20 days after signature."
export const alternative = original.replace("20 days", "10 days")
export const proof = "The supplier must wait until day 12 after signature for colour proof approval before printing."
export const reason = "The brochures would be due before the supplier can start printing."
export const suggestion = "Printing starts on colour proof approval. The delivery period runs from that approval."

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const local = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return local(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-trial-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    const target = JSON.parse(payload.input).clauses.find(row => row.text === proof)?.key
    const findings = [{ kind: "conflict", target, alternative, quote: proof, reason, suggestion }]
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
  }
}
