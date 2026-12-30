// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { recordRound } from "../../../src/server/negotiation-history.ts"

export const proposal = "The fixed fee is £9,500 plus VAT."
export const message = "Please include two training sessions with the handover."
export const agreed = "The client must pay within 21 days of receiving the invoice."
export const draft = [
  "The fixed fee is £12,000 plus VAT. The client must pay within 45 days of receiving the invoice.",
  "The supplier will deliver the website by 30 April 2027.",
  "Either party may terminate on written notice.",
]
export const old = ["A private historical price.", "The supplier will deliver the website by 1 March 2027.", "A private historic clause."]

export async function revise(pool, scope, base, texts) {
  const order = ["payment", "services", "termination"]
  const clauses = Object.fromEntries(order.map((id, i) => [id, {
    type: "doc", attrs: { title: ["Fees and payment", "Delivery", "Termination"][i] },
    content: [{ type: "paragraph", content: [{ type: "text", text: texts[i] }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft: { order, clauses } })).revision, base + 1)
}

export async function setupDeal(pool, owner) {
  const earlier = { ...owner, contractId: randomUUID() }
  assert(await createContract(pool, earlier, "Master services agreement"))
  await revise(pool, earlier, 1, old)
  await revise(pool, owner, 1, draft)
  const round = {
    id: randomUUID(), revision: 2, sent: 2, previous: 0, policy: 0, label: "Private round label",
    party: "Private client identity", date: "2026-11-30", role: "supplier",
    reply: "Confidential negotiation reply.",
    points: [{
      change: { kind: "replace", clause: "1", incoming: "A confidential opening bid.", uncertain: false },
      position: "counter", reason: "A confidential rationale.", counter: agreed, subject: "", question: "",
      concession: "both", agreed,
    }],
  }
  assert.deepEqual(await recordRound(pool, owner, round), { status: "saved", number: 1 })
  const sources = [
    { kind: "proposal", standing: "proposed", priority: "unknown", text: proposal },
    { kind: "correspondence", standing: "unknown", priority: "unknown", text: message },
    { kind: "record", standing: "agreed", priority: "unknown", id: earlier.contractId, head: 2, revision: 2, clause: "2" },
    { kind: "round", standing: "agreed", priority: "source", latest: 1, number: 1, clauseId: "payment" },
  ]
  return { earlier, round, sources }
}
