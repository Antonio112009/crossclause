// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const question = "We agreed 14 days for the final invoice. Check the agreement for conflicting deadlines and other risks."
export const agreement = [
  { clause: "1", heading: "Fees and payment", text: "The Client must pay the final invoice within 30 days of receipt." },
  { clause: "2", heading: "Payment schedule", text: "The final invoice is payable within 21 days of receipt." },
  { clause: "3", heading: "Acceptance", text: "The Client must approve the work after delivery." },
  { clause: "4", heading: "Termination", text: "The Supplier may terminate this agreement if approval is late." },
  { clause: "5", heading: "Deposit", text: "The Client must pay the deposit within 7 days of signing." },
]

const evidence = ({ clause, text }) => ({ clause, quote: text })
export const summary = "Two deadlines conflict for the same invoice. The deposit has a separate trigger."
export const findings = [
  { kind: "contradiction", severity: "high", title: "Conflicting final invoice deadlines", party: "Supplier",
    risk: "The Supplier may have to wait longer for payment than agreed.", question: "",
    evidence: agreement.slice(0, 2).map(evidence),
    edits: [
      { clause: "1", original: "30 days", replacement: "14 days", reason: "Use the agreed deadline in the payment clause.",
        expectedEffect: "The invoice falls due two weeks after receipt." },
      { clause: "2", original: "21 days", replacement: "14 days", reason: "Align the payment schedule with the same deadline.",
        expectedEffect: "The schedule no longer allows a further week." },
    ] },
  { kind: "risk", severity: "medium", title: "No approval period", party: "Client",
    risk: "The Client could face termination without a clear deadline for approval.",
    question: "How long does the Client have to approve the work?", evidence: agreement.slice(2, 4).map(evidence), edits: [] },
]

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  const { method, url, redirect } = request
  const allowed = method === "POST" && url === "https://api.openai.com/v1/responses" &&
    request.headers.get("authorization") === "Bearer synthetic-review-key"
  const payload = allowed ? await request.json() : null
  appendFileSync(journal, JSON.stringify({ method, url, redirect, payload }) + "\n")
  if (!allowed) return new Response(null, { status: 403 })
  const answer = payload.instructions.includes("Agent task: recheck.")
    ? { summary: "The invoice periods agree. Check the deadline for approval.", findings: [findings[1]] }
    : { summary, findings }
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 850, output_tokens: 390 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
}
