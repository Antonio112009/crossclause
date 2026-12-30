// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".smart-memory"
export const insurance = "Our insurance now covers software development."
export const request = "The client might ask for a discount on this project."
export const account = insurance + " " + request
export const previous = "We do not have software development cover."

// Accept only synthetic requests made by this fixture's isolated Next server.
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const call = new Request(input, init)
    if (new URL(call.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (call.method !== "POST" || call.url !== "https://api.openai.com/v1/responses" ||
        call.headers.get("authorization") !== "Bearer synthetic-extraction-key") return new Response(null, { status: 403 })
    const payload = await call.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    const answer = { suggestions: [
      { party: "company", text: insurance, quote: insurance, kind: "confirmed", scope: "standing",
        reason: "The earlier statement excludes this work.", relation: "conflict", matches: ["M1"] },
      { party: "client", text: request, quote: request, kind: "hypothetical", scope: "deal",
        reason: "No discount has been agreed.", relation: "new", matches: [] },
    ] }
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 530, output_tokens: 210 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
  }
}
