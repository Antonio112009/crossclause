// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".hidden-effects"
export const material = "The customer may provide final artwork up to 15 days after signature."
export const finding = {
  edit: "E1", target: "C2", quote: material,
  reason: "The print run requires final artwork.",
  effect: "Delivery could fall due five days before the artwork arrives.",
  check: "Consider starting the delivery period on receipt of the artwork.",
}
const optional = {
  edit: "E1", target: "C4", quote: "Commercial terms remain confidential.",
  reason: "An earlier launch might leave less time to brief staff.",
  effect: "Staff might disclose pricing by mistake.",
  check: "Confirm the briefing schedule.",
}

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  let count = 0
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-effects-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    count++
    const known = { ...finding, target: "C5", quote: "Work ends on completion of packaging",
      reason: "The agreed end date depends on packaging.", effect: "Packaging could start sooner.",
      check: "Confirm the start date." }
    const findings = [
      [{ ...finding, quote: "Invented customer obligation." }],
      [finding, known],
      [],
      [finding, optional],
      [optional],
    ][count - 1] ?? []
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
  }
}
