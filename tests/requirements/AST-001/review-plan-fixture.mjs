// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const goal = "Review the agreement and attack my contract"
export const agreement = [
  { clause: "1", heading: "Invoice", text: "The Client must settle the invoice within 14 days of receipt." },
  { clause: "2", heading: "Payment schedule", text: "The Client has 30 days from receipt to settle the invoice." },
]
export const summaries = {
  review: "The invoice and payment schedule set different deadlines.",
  attack: "The Client could rely on the longer deadline to challenge a demand for payment.",
}
export const advice = [
  { kind: "review", reason: "Check the agreement for conflicting terms." },
  { kind: "attack", reason: "Test how the other party could challenge the obligations." },
]
const evidence = agreement.map(({ clause, text }) => ({ clause, quote: text }))
function answer(input) {
  if (input.progress) return { steps: [advice[1]] }
  if (!input.agreement && input.goal) return { steps: advice }
  if (!input.attack) return { summary: summaries.review, findings: [{
    kind: "contradiction", severity: "high", title: "Two periods for one invoice", party: "Supplier",
    risk: "A demand on day fifteen may be premature.", question: "Which period was agreed?", evidence, edits: [],
  }] }
  return { summary: summaries.attack, findings: [{
    kind: "risk", severity: "medium", title: "A contested late payment", party: input.attack.protectedParty,
    risk: "The Supplier may not recover interest for the disputed period.", question: "Which clause takes priority?",
    dispute: {
      event: "The Client pays on day thirty.", assumption: "The Client received the invoice immediately.",
      objective: "Avoid paying interest.", claim: "The schedule gives us thirty days.",
      defence: "The invoice clause requires payment within fourteen days.",
      reply: "The schedule does not refer to the shorter deadline.",
      missingEvidence: "Any agreed priority of terms.", counterRisk: "The first clause could prevail.",
      compromise: "Set one period of twenty days.", tradeOff: "The Supplier must wait longer for payment.",
    },
    evidence, edits: [],
  }] }
}

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const allowed = request.method === "POST" && request.url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-plan-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify(payload) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const text = JSON.stringify(answer(JSON.parse(payload.input)))
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 950, output_tokens: 410 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
}
