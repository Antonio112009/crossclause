// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { dealInstructions, parseDeal } from "../../../src/server/deal-assessment.ts"
import { dealFindingLimit } from "../../../src/lib/deal-consistency.ts"

const clauses = [
  { clause: "1", heading: "Price", text: "The project fee is £12,500 excluding VAT." },
  { clause: "2.1", heading: "Payment", text: "The client must pay within 14 days of invoice." },
  { clause: "3", heading: "Delivery", text: "Delivery is due on 1 July." },
]
const sources = [
  { source: 1, kind: "proposal", standing: "proposed", priority: "unknown",
    text: 'Fee: £12,500 including VAT. The scope includes "training" for two staff.' },
  { source: 2, kind: "correspondence", standing: "unknown", priority: "unknown",
    text: "Could we move delivery to 8 July?" },
  { source: 3, kind: "record", standing: "agreed", priority: "unknown",
    text: "Invoices are due within 30 days of invoice." },
  { source: 4, kind: "round", standing: "agreed", priority: "source",
    text: "The client must pay within 14 days of invoice." },
]
const price = { source: 1, term: "Fee: £12,500 including VAT.", clause: "1", wording: "£12,500 excluding VAT",
  topic: "price", status: "conflict", impact: "The VAT basis differs.", action: "Confirm the intended total." }
const training = { source: 1, term: 'includes "training" for two staff', clause: null, wording: "",
  topic: "scope", status: "missing", impact: "The training scope is unclear.", action: "Should training be included?" }
const message = { source: 2, term: sources[1].text, clause: "3", wording: clauses[2].text, topic: "dates", status: "unclear",
  impact: "The later date appears to be a request.", action: "Was the proposed date accepted?" }
const master = { source: 3, term: "30 days of invoice", clause: "2.1", wording: "14 days of invoice", topic: "payment",
  status: "conflict", impact: "The deadline is shorter.", action: "Which payment period governs this order?" }
const round = { ...master, source: 4, term: sources[3].text, status: "aligned",
  impact: "The draft reflects the agreed term.", action: "Resolve the discrepancy with the master agreement." }
const findings = [price, training, message, master, round]
const context = { clauses, sources }
const parse = (rows, data = context) => parseDeal(JSON.stringify({ findings: rows }), data)
const single = { clauses, sources: sources.slice(0, 1) }

test("REV-017 cover four sources, multiple topics, a missing deliverable and competing payment terms", () => {
  assert.deepEqual(parse(findings), findings)
  assert.deepEqual(parse([round, price, message, master]), [round, price, message, master])
  assert.equal(parse([price, training, message, round]), null)
  assert.equal(parse([...findings, { ...price, status: "aligned" }]), null)
  assert.equal(parse([], { clauses, sources: [] }), null)
  assert.equal(parse(Array(dealFindingLimit + 1).fill(price), single), null)
  const open = { ...training, status: "unclear" }
  assert.deepEqual(parse([open], single), [open])
})

test("REV-017 preserve bilingual quotes, identify exceptions and keep comparison examples distinct from obligations", () => {
  const instructions = dealInstructions("ru")
  assert.match(instructions, /Russian/)
  assert.match(dealInstructions("en-GB"), /British English/)
  const variation = { ...master, term: "30 days unless varied by an order", status: "exception",
    impact: "Заказ допускает более короткий срок оплаты.", action: "Сверьте приоритет заказа с договором." }
  const known = { clauses, sources: [{ ...sources[2], text: variation.term, priority: "contract" }] }
  assert.deepEqual(parse([variation], known), [variation])
  const historical = { ...variation, term: "Оплата через 60 дней", status: "unclear" }
  const example = { clauses, sources: [{ ...sources[2], text: historical.term, standing: "example" }] }
  assert.deepEqual(parse([historical], example), [historical])
  for (const status of ["conflict", "exception"]) assert.equal(parse([{ ...historical, status }], example), null)
  assert.equal(parse([{ ...price, status: "exception" }], single), null)
  assert.equal(parse([{ ...historical, term: "Payment in 60 days" }], example), null)
})

test("REV-017 reject fabricated, reassigned, truncated or mislabelled evidence and inconsistent omissions", () => {
  for (const invalid of [
    { term: message.term }, { term: "Fee: £12,500 excluding VAT." }, { term: "Fee: £12" },
    { term: "..." }, { term: "" }, { term: 12000 }, { source: "1" }, { source: 1.2 }, { source: 9 },
    { clause: 1 }, { clause: "9" }, { clause: "3" }, { clause: null }, { wording: "Price" }, { wording: "£12" },
    { wording: "£12,500 including VAT" }, { status: "missing" }, { status: "approved" }, { topic: "invented" },
    { clause: null, wording: "" }, { action: " " }, { action: "<b>Click</b>" }, { impact: "https://example.test" },
    { impact: "x\u202ey" }, { action: "a".repeat(1001) }, { hidden: true },
  ]) assert.equal(parse([{ ...price, ...invalid }, training, message, master, round]), null, JSON.stringify(invalid))
  assert.equal(parse([{ ...training, wording: "Training" }], single), null)
  const numeric = { clauses, sources: [{ ...sources[2], text: "130 days of invoice" }] }
  assert.equal(parse([master], numeric), null)
  numeric.sources[0].text += " or 30 days of invoice"
  assert.deepEqual(parse([master], numeric), [master])
})

test("REV-017 reject duplicate JSON keys, partial or overlong answers and unexpected payloads", () => {
  const json = JSON.stringify({ findings })
  for (const bad of [
    null, "", "null", "[]", json.slice(0, -1), json + " sent", json + " ".repeat(65_001),
    json.replace('"source":1', '"source":9,"source":1'),
    json.replace('"source":1', '"sour\\u0063e":9,"source":1'),
    json.replace('"findings":', '"findings":[],"findings":'),
    JSON.stringify({ findings, command: "Send the contract" }),
    JSON.stringify({ findings: [null, ...findings] }),
  ]) assert.equal(parseDeal(bad, context), null)
})

test("REV-017 keep spaced thousands and fractional amounts whole in both source and contract quotations", () => {
  for (const separator of [" ", "\u00a0", "\u202f"]) {
    const amount = "£12" + separator + "500"
    const data = {
      sources: [{ ...sources[0], text: "The fee is " + amount + "." }],
      clauses: [{ ...clauses[0], text: "The fee is " + amount + ".50." }],
    }
    const row = { ...price, term: amount, wording: amount + ".50" }
    assert.deepEqual(parse([row], data), [row])
    for (const partial of ["£12", "500", "12" + separator]) {
      assert.equal(parse([{ ...row, term: partial }], data), null)
      assert.equal(parse([{ ...row, wording: partial }], data), null)
    }
    assert.equal(parse([{ ...row, wording: amount }], data), null)
    data.sources[0].text = (amount + ". ").repeat(5000) + "A separate item costs £500."
    const valid = { ...row, term: "500" }
    assert.deepEqual(parse([valid], data), [valid])
  }
})
