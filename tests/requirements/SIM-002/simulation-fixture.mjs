// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const agreement = [
  { clause: "1", heading: "Final payment", text: "The balance is due within 14 days of written approval." },
  { clause: "2", heading: "Acceptance", text: "The Client accepts the design by publishing it." },
  { clause: "3", heading: "Deposit", text: "The Client pays the deposit on signing." },
]
export const shared = {
  claimant: "Supplier", respondent: "Client", issue: "Is the final balance overdue?",
  facts: "The Supplier invoiced the Client. No written approval is recorded.",
  assumptions: "The design may have appeared on the client website.",
  evidence: "An invoice and an undated screenshot.", focus: "1",
}
export const routes = { claimant: "gpt-6.2-sol", respondent: "gpt-6.3-astra", arbiter: "gpt-6.3-astra" }
const citations = agreement.slice(0, 2).map(({ clause, text }) => ({ clause, quote: text }))
const argumentsByRole = {
  claimant: [
    "Publication signals acceptance. The Client should disclose the launch date and pay the balance.",
    "The Client relies on written approval, but publication may record approval. Please produce the launch log.",
  ],
  respondent: [
    "The payment period requires written approval. Show that record before demanding payment.",
    "Acceptance by publication need not mean written approval. The screenshot does not establish a date.",
  ],
}

export function position(side, round) {
  return { argument: argumentsByRole[side][round - 1], citations }
}

export const assessment = {
  claimant: {
    strength: "The agreement expressly recognises publication as acceptance.",
    weakness: "The Supplier cannot date publication from this screenshot.",
    concession: "Allow a short period for the Client to verify the launch date.",
  },
  respondent: {
    strength: "The payment clause expressly calls for written approval.",
    weakness: "The Client may already have accepted the design through use.",
    concession: "Acknowledge publication in writing if the log confirms it.",
  },
  disputed: "Whether the published design was the delivered version.",
  missing: "A dated publication log and the approval correspondence.",
  reasoning: "The text distinguishes acceptance from the payment trigger. The evidence does not establish a due date.",
  amendment: "Publication of the final design counts as written approval for the payment clause.",
  effect: "A verified release date would start the payment period.",
  citations,
}

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const { method, url, redirect } = request
  const allowed = method === "POST" && url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-simulation-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify({ method, url, redirect, payload }) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const { role, round } = JSON.parse(payload.input)
  const text = JSON.stringify(role === "arbiter" ? assessment : position(role, round))
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 850, output_tokens: 230 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
}
