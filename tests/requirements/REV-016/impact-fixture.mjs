// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".impact-check"
export const statements = ["The Supplier maintains insurance.", "The Client receives evidence of cover."]
export const replacements = ["Work starts only after the Supplier obtains insurance.", "The Client receives evidence before work starts."]
export const reason = "The duty assumes continuous cover."

// Only the isolated fixture server receives a synthetic provider response.
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-impact-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    const { clauses } = JSON.parse(payload.input)
    const evidence = statements.map(quote => ({ key: clauses.find(row => row.text.includes(quote)).key, quote }))
    const answer = {
      summary: "Review cover and the related certificate before starting work.",
      risks: [{ level: "high", reason, company: "Work could breach the undertaking.",
        counterparty: "The Client could lack evidence.", evidence }],
      edits: evidence.map(({ key, quote }, i) => ({ key, original: quote, replacement: replacements[i],
        reason: "Coordinate commencement and evidence.", expectedEffect: "Both duties depend on cover." })),
    }
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
  }
}
