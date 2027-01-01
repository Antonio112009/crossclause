// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, writeFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"

const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.hostname === "example.test") throw Error("Unexpected transfer")
  if (url.hostname !== "api.openai.com") return original(input, init)
  if (url.pathname !== "/v1/responses" || request.headers.get("authorization") !== "Bearer synthetic-model-key") {
    return new Response(null, { status: 403 })
  }
  const { model, input: content } = await request.json()
  const { question, agreement } = JSON.parse(content)
  const included = ["What is promised?", "Hold this reply"].includes(question) && agreement?.includes("Dispatch in five days.") && !content.includes("Payment on acceptance.")
  if (included && question === "Hold this reply") {
    const gate = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG
    writeFileSync(gate + ".holding", "")
    const deadline = Date.now() + 20_000
    while (!existsSync(gate + ".resume")) {
      if (Date.now() >= deadline) throw Error("The test did not release the synthetic reply")
      await delay(50)
    }
  }
  const omitted = content === JSON.stringify({ question: "New topic" })
  const quoted = content === JSON.stringify({ question: "Compare these", quotes: [
    { clause: "1", text: "five days" }, { clause: "1", text: "five days" }, { clause: "2", text: "ten days" },
  ] })
  const refreshed = content === JSON.stringify({ question: "Check the deadline", quotes: [
    { clause: "2", text: "five days" }, { clause: "1", text: "six days" },
  ] })
  const selected = content === JSON.stringify({ question: "Compare the selected clauses", agreement: [
    { clause: "3", heading: "Fees and payment", text: "Pay in ten days." },
    { clause: "1", heading: "Scope of services", text: "Dispatch in five days." },
    { clause: "2", heading: "Delivery and acceptance", text: "Review in two days." },
  ] })
  if (!included && !omitted && !quoted && !selected && !refreshed) return new Response(null, { status: 422 })
  const reply = refreshed ? "Refreshed passages received." : selected ? "Three clauses received." : quoted ? "Three passages received." :
    included ? "Private reply about dispatch." : "Only the new question arrived."
  return Response.json({
    model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: reply }] }],
  })
}
