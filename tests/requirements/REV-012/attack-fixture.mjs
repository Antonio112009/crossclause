// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const attack = { profile: "nonPayment", protectedParty: "Supplier", opponent: "Client", focus: "1" }
export const question = "What if the Client uses the work in a campaign but stays silent about acceptance?"
export const agreement = [
  { clause: "1", heading: "Payment", text: "The Client must pay the balance within 14 days of written acceptance." },
  { clause: "2", heading: "Acceptance schedule", text: "Use of the work in a public campaign counts as acceptance." },
  { clause: "3", heading: "Deposit", text: "The deposit is due on signing." },
]
export const summary = "Payment depends on whether public use can replace written acceptance."

export function exchange(overrides = {}) {
  return {
    kind: "risk", severity: "high", title: "Payment without written approval", party: "Supplier",
    risk: "The Supplier may struggle to establish when the balance fell due.",
    question: "Should launch of the campaign start the payment period?",
    dispute: {
      event: "The Client launches a campaign but sends no approval letter.",
      assumption: "The campaign uses the final work supplied under this agreement.",
      objective: "Delay the balance until written approval.",
      claim: "We sent no acceptance letter, so the payment period has not begun.",
      defence: "The schedule treats public use as acceptance.",
      reply: "The schedule does not say that use satisfies the writing requirement.",
      missingEvidence: "Dated proof of publication and a copy of the final work.",
      counterRisk: "The Client may have triggered acceptance by publishing the work.",
      compromise: "Allow five days after launch to report defects.",
      tradeOff: "The Supplier would have to wait longer for payment.",
    },
    evidence: agreement.slice(0, 2).map(({ clause, text }) => ({ clause, quote: text })),
    edits: [{ clause: "1", original: "written acceptance", replacement: "written acceptance or earlier public use under the acceptance schedule",
      reason: "Align the payment trigger with the acceptance schedule.",
      expectedEffect: "Either form of acceptance starts the same payment period." }],
    ...overrides,
  }
}

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const { method, url, redirect } = request
  const allowed = method === "POST" && url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-attack-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify({ method, url, redirect, payload }) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const text = JSON.stringify({ summary, findings: [exchange()] })
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 950, output_tokens: 410 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
}
