// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".wording-options"
export const original = "The supplier must deliver the brochures within 20 days after signature."
export const short = original.replace("20 days", "10 days")
export const medium = original.replace("20 days", "18 days")
export const proof = "The supplier must wait until day 12 after signature for colour proof approval before printing."
export const payment = "The customer pays on delivery."
export const moveStart = "The delivery period starts when the customer approves the colour proof in writing."
export const alignPayment = "The customer pays on receipt of the completed print run."

function response({ clauses }) {
  const key = text => clauses.find(row => row.text === text)?.key
  return { options: [
    { id: "A", original, alternative: short,
      supplier: { level: "weaker", reason: "The supplier cannot start printing before the proposed delivery deadline." },
      customer: { level: "mixed", reason: "The earlier deadline may be of little benefit if the artwork arrives too late." },
      findings: [{ target: key(proof), kind: "conflict", alternative: short, quote: proof,
        reason: "Colour proof approval falls two days after delivery is due.", suggestion: moveStart }] },
    { id: "B", original, alternative: medium,
      supplier: { level: "weaker", reason: "The supplier has three days to print if the artwork arrives on the last permitted day." },
      customer: { level: "stronger", reason: "The customer can expect delivery two days earlier." },
      findings: [{ target: key(payment), kind: "followUp", alternative: medium, quote: payment,
        reason: "Payment could fall due earlier. Clarify whether partial delivery triggers payment.", suggestion: alignPayment }] },
  ] }
}

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const local = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return local(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-options-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    const answer = response(JSON.parse(payload.input))
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 700, output_tokens: 450 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
  }
}
