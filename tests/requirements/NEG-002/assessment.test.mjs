// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseNegotiation, validNegotiation } from "../../../src/server/negotiation-assessment.ts"
import { advice, change, omission } from "./advice.mjs"

const changes = [change, omission]
const read = findings => parseNegotiation(JSON.stringify({ findings }), changes)
const [payment, cap] = advice

test("NEG-002 match one risk and counter to each change regardless of answer order", () => {
  const parsed = read([cap, payment])
  assert.deepEqual(parsed.map(item => item.counter), advice.map(item => item.counter))
  assert.equal(parsed[1].severity, "high")
  assert.equal(read([payment, { ...cap, counter: "" }])[1].counter, "")
  for (const wrong of [[payment], [payment, payment], [payment, { ...cap, item: 3 }], [payment, { ...cap, clause: "9" }],
    [payment, { ...cap, severity: "fair" }], [payment, { ...cap, send: true }], [{ ...payment, counter: change.incoming }, cap]]) {
    assert.equal(read(wrong), null)
  }
  assert.equal(parseNegotiation(JSON.stringify({ findings: advice }).replace('"item":1', '"item":1,"item":1'), changes), null)
})

test("NEG-002 prevent copied private analysis and unsupported links from entering any reply field", () => {
  for (const key of ["question", "replyReason", "counter"]) {
    for (const value of ["Visit https://example.test", "<b>yes</b>", "Regarding " + payment.ourRisk.toUpperCase()]) {
      assert.equal(read([payment, { ...cap, [key]: value }]), null)
    }
  }
})

test("NEG-002 reject invalid revisions, hidden fields, excess changes and mislabelled additions", () => {
  const valid = { sent: 2, revision: 3, route: "test", depth: "auto", locale: "ru", replyLocale: "en-GB", role: "supplier", changes }
  assert(validNegotiation(valid))
  const add = { kind: "add", clause: null, uncertain: true, incoming: "An additional obligation." }
  assert(validNegotiation({ ...valid, changes: [add, omission, change] }))
  for (const invalid of [{ sent: 4 }, { revision: 2.1 }, { instructions: "hidden" }, { role: "neutral" }, { changes: [] },
    { changes: [add, omission, change, add] }, { changes: [{ ...add, incoming: "x".repeat(120001) }] },
    { changes: [{ ...add, clause: "2" }] }, { changes: [{ ...change, original: "forged" }] },
    { changes: [{ ...omission, incoming: "hidden" }] }]) assert(!validNegotiation({ ...valid, ...invalid }))
})
