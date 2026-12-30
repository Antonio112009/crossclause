// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { scenarioIds } from "../../../src/lib/scenarios.ts"
import { scenarioSignals } from "../../../src/lib/scenario-rules.ts"

const passage = (text, clause = "services") => ({ clause, label: "1. Services", text })
const read = (id, text, role = "supplier") => scenarioSignals(id, role, [passage(text)])

// For each event, the last example names the topic without settling the question.
const examples = {
  materials: [
    "If the Client delays supplying materials, the Supplier may extend the delivery deadline.",
    "The Supplier must meet the delivery deadline despite late materials.",
    "The Client must provide materials by Friday.",
  ],
  silence: [
    "The work is deemed accepted if the Client does not respond within 7 days.",
    "Silence does not constitute acceptance.",
    "The Client has five Business Days to accept the deliverables.",
  ],
  staff: [
    "The Supplier may replace unavailable key staff.",
    "The Supplier must obtain the Client’s written approval before replacing key personnel.",
    "The parties will discuss key staff.",
  ],
  outage: [
    "The Supplier is not liable for third-party API outages.",
    "The Supplier remains liable for third-party API outages.",
    "An external API outage is possible.",
  ],
  pricing: [
    "The Supplier may increase fees if API costs rise.",
    "The Supplier must absorb increases in API prices.",
    "API costs are shown separately.",
  ],
  source: [
    "The Supplier retains ownership of the source code.",
    "The Supplier shall deliver the source code to the Client on request.",
    "The Client may request source code.",
  ],
  unpaid: [
    "The Client must not use the work before payment.",
    "The Client may use the work before payment.",
    "The parties will discuss unpaid work.",
  ],
  termination: [
    "On termination, the Client must pay for work completed.",
    "The Client may terminate this agreement without paying for work completed.",
    "Either party may terminate on notice.",
  ],
  partial: [
    "The Client must pay for partial performance.",
    "The Client may withhold payment for incomplete work.",
    "Partial delivery is possible.",
  ],
  insolvency: [
    "The Supplier may suspend services if the Client becomes insolvent.",
    "If the Client becomes insolvent, the Supplier must continue providing the services.",
    "The parties will discuss the possibility of insolvency.",
  ],
}

for (const id of scenarioIds) {
  test("SIM-003 distinguish both positions, a mere mention and absent terms for " + id, () => {
    const [supplier, client, mention] = examples[id]
    for (const role of ["supplier", "client"]) {
      const [signal] = read(id, role === "supplier" ? supplier : client, role)
      assert.equal(signal.kind, "protection")
      assert.equal(signal.quote, role === "supplier" ? supplier : client)
      assert.deepEqual(read(id, mention, role), [{ clause: "services", kind: "mention", quote: mention }])
      assert.deepEqual(read(id, "The meeting starts at noon.", role), [])
    }
  })
}

test("SIM-003 preserve the exact competing passages, punctuation and clause keys in document order", () => {
  const [block, permit] = examples.unpaid
  const varied = "The CLIENT shall not use   the work before full payment."
  const passages = [passage("Other terms apply.  " + block + " " + permit), passage(varied, "payment")]
  const expected = [
    { clause: "services", quote: block, kind: "protection", aspect: "usage" },
    { clause: "services", quote: permit, kind: "exposure", aspect: "usage" },
    { clause: "payment", quote: varied, kind: "protection", aspect: "usage" },
  ]
  assert.deepEqual(scenarioSignals("unpaid", "supplier", passages), expected)
  assert.deepEqual(scenarioSignals("unpaid", "client", passages), expected.map(item =>
    ({ ...item, kind: item.kind === "protection" ? "exposure" : "protection" })))
})

test("SIM-003 and SIM-005 separate a payment obligation from permission and preserve the deadline unit", () => {
  for (const [period, days, clock] of [
    ["14 days", 14, "calendar"], ["1 calendar day", 1, "calendar"],
    ["20 Business Days", 20, "business"], ["30 working days", 30, "business"],
  ]) {
    const quote = "The Client must pay all invoices within " + period + "."
    const term = { clause: "services", quote, aspect: "payment", days, clock }
    assert.deepEqual(read("unpaid", quote), [{ ...term, kind: "protection" }])
    assert.deepEqual(read("unpaid", quote, "client"), [{ ...term, kind: "mention" }])
  }
  const relaxed = "The Client may pay all invoices within 30 days."
  assert.deepEqual(read("unpaid", relaxed), [{ clause: "services", quote: relaxed, kind: "exposure", aspect: "payment" }])
  assert.deepEqual(read("unpaid", relaxed, "client"), [{ clause: "services", quote: relaxed, kind: "mention", aspect: "payment" }])
  const receipt = "The Customer shall pay each valid invoice within 15 days of receipt."
  assert.equal(read("unpaid", receipt)[0].days, 15)
})

test("SIM-003 avoid extracting a clock from alternatives, other duties, exceptions or different triggers", () => {
  for (const quote of [
    "The Supplier must pay invoices within 30 days.",
    "The Client must dispute all invoices within 14 days.",
    "The Client must not pay invoices within 5 days.",
    "The Client must pay all invoices within 14 or 30 days.",
    "The Client must pay invoices within 14 days unless delivery is disputed.",
    "The Client must pay invoices within 14 days of acceptance.",
    "The Client must pay the deposit invoice within 2 days.",
    "The Client must pay invoices within 1.5 days.",
    "The Client must pay invoices within 0 days.",
    "The Client must pay invoices within 5 days; subject to a signed certificate.",
  ]) assert.deepEqual(read("unpaid", quote), [{ clause: "services", quote, kind: "mention" }])
})

test("SIM-003 leave wrong actors, bare requests, excluded terms and quoted examples for review", () => {
  for (const [id, text] of [
    ["materials", "If the Supplier delays supplying materials, the Supplier may extend the delivery deadline."],
    ["silence", "The work is not deemed accepted after 10 days."],
    ["staff", "The Supplier may discuss replacing key personnel."],
    ["outage", "The Client is not liable for third-party API outages."],
    ["pricing", "The Supplier may increase fees if API costs do not rise."],
    ["source", "The Supplier must not claim ownership of source code."],
    ["unpaid", "The Client may not prohibit use of the work before payment."],
    ["unpaid", "“The Client may use the work before payment.”"],
    ["termination", "On termination, the Supplier must pay for completed work."],
    ["partial", "The Client may ask about payment for partial performance."],
    ["insolvency", "The Supplier may suspend services if the Supplier becomes insolvent."],
  ]) {
    assert.equal(read(id, text)[0]?.kind, "mention", text)
    assert.equal(read(id, text, "client")[0]?.kind, "mention", text)
  }
})

test("SIM-003 allow a shared safeguard and avoid inferring a loss for the other side", () => {
  for (const [id, text] of [
    ["materials", "If the Client supplies materials late, the delivery deadline is extended only by the actual delay."],
    ["staff", "The Supplier may replace unavailable key staff with equally qualified personnel."],
    ["partial", "The Client must pay for completed milestones."],
  ]) {
    for (const role of ["supplier", "client"]) assert.equal(read(id, text, role)[0].kind, "protection")
  }
  const refund = "On termination, the Supplier must refund fees for undelivered work."
  assert.equal(read("termination", refund, "client")[0].kind, "protection")
  assert.equal(read("termination", refund)[0].kind, "mention")
  assert.equal(read("termination", examples.termination[0], "client")[0].kind, "mention")
})
