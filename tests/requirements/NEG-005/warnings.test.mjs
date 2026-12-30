// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { localWarnings } from "../../../src/lib/negotiation-warnings.ts"

const days = n => "The client must pay within " + n + " days."
const clause = (id, clause, heading, text) => ({ id, clause, heading, text, current: text, conflict: false })
const payment = clause("fees", "2.1", "Fees and payment", days(14))
const liability = clause("cap", "3", "Liability", "Our liability is capped at £500.")
const point = (clause, incoming) => ({
  change: { clause, incoming, kind: "replace", uncertain: false },
  position: "", subject: "", reason: "", counter: "", question: "", concession: "none", agreed: "",
})
const agreed = (number, wording, prior = payment) => ({
  number, clause: prior.clause, clauseId: prior.id, heading: prior.heading, agreed: wording,
  concession: "none", wording, role: "supplier",
})
function fixture() {
  return {
    base: { clauses: [payment, liability], sent: 2, revision: 3, savedAt: "" },
    ledger: {
      policy: 1, latest: 3, owner: false,
      rules: [{ kind: "payment", value: "30" }],
      terms: [agreed(2, days(21))],
    },
    points: [{ ...point("2.1", days(45)), position: "counter", counter: days(35) }],
    role: "supplier", reply: "",
  }
}

test("NEG-005 distinguishes 45 and 35 days against a 30-day limit and a 21-day agreement, including live letter edits", () => {
  const input = fixture()
  input.reply = "Предлагаем оплату в течение 28 календарных дней."
  const before = structuredClone(input)
  assert.deepEqual(localWarnings(input).map(w => [w.source, w.kind, w.days, w.limit, w.rule, w.round]), [
    ["client", "limit", 45, 30, 1, undefined],
    ["client", "longer", 45, 21, undefined, 2],
    ["position", "limit", 35, 30, 1, undefined],
    ["position", "longer", 35, 21, undefined, 2],
    ["reply", "longer", 28, 21, undefined, 2],
  ])
  assert.deepEqual(input, before)
  input.points[0].counter = days(30)
  input.reply = days(21)
  const warnings = localWarnings(input)
  assert.deepEqual(warnings.filter(w => w.source !== "client"), [{
    kind: "longer", source: "position", item: 1, evidence: days(30), days: 30, limit: 21, round: 2, baseline: days(21),
  }])
  input.reply = "We suggest Net 60."
  assert.ok(localWarnings(input).some(w => w.source === "reply" && w.kind === "limit" && w.days === 60))
})

test("NEG-005 uses the last confirmed term on the stable clause through renumbering and unconfirmed concessions", () => {
  const input = fixture()
  input.ledger.rules = []
  input.ledger.terms = [
    { ...agreed(3, days(60)), agreed: "", concession: "us" },
    { ...agreed(2, days(21)), clause: "1" },
    agreed(1, days(14)),
    { ...agreed(3, days(90)), clauseId: "different-id" },
    { ...agreed(3, days(75)), clauseId: null },
  ]
  input.points = [point("2.1", "28 days")]
  const warnings = localWarnings(input)
  assert.ok(warnings.some(w => w.kind === "longer" && w.round === 2 && w.days === 28 && w.limit === 21))
  assert.ok(warnings.some(w => w.kind === "uncertain" && w.round === 2))
  input.points = [point("2.1", days(21))]
  input.ledger.terms = [agreed(2, days(21))]
  assert.deepEqual(localWarnings(input), [])
})

test("NEG-005 accepts, declines and manual agreements use their own wording, never stale hidden counter text", () => {
  const input = fixture()
  input.points[0].position = "accept"
  input.points[0].agreed = days(40)
  const warnings = localWarnings(input)
  assert.deepEqual(warnings.filter(w => w.kind === "limit").map(w => [w.source, w.days]), [
    ["client", 45], ["position", 45], ["agreed", 40],
  ])
  input.points[0].position = "decline"
  assert.ok(!localWarnings(input).some(w => w.source === "position" && w.kind === "limit"))
  input.points[0].position = "clarify"
  assert.ok(!localWarnings(input).some(w => w.source === "position"))
})

test("NEG-005 checks literal whole phrases including deleted protections and wording introduced only in a reply", () => {
  const input = fixture()
  input.ledger.rules = [
    { kind: "protect", value: "capped at £500" },
    { kind: "avoid", value: "unlimited liability" },
    { kind: "avoid", value: "limited liability" },
    { kind: "avoid", value: "без ограничений" },
    { kind: "custom", value: "Escalate commercial exceptions." },
  ]
  input.points = [
    { ...point("3", "UNLIMITED\nliability."), position: "counter", counter: "Liability is CAPPED at £500." },
    point("2.1", days(21)),
  ]
  input.reply = "Пункт 3 нашей редакции · Ответственность\nБез ограничений."
  const warnings = localWarnings(input)
  assert.deepEqual(warnings.map(w => [w.item, w.source, w.kind, w.rule]), [
    [null, "client", "custom", 5],
    [1, "client", "protect", 1],
    [1, "client", "avoid", 2],
    [1, "reply", "protect", 1],
    [1, "reply", "avoid", 4],
  ])
  input.points = [{ ...point("3", ""), change: { clause: "3", incoming: "", kind: "omit", uncertain: true } }]
  input.reply = ""
  assert.ok(localWarnings(input).some(w => w.kind === "protect" && w.baseline === liability.text))
})

test("NEG-005 flags possible weakening without inferring agreement or mapping a new addition to a numbered clause", () => {
  const input = fixture()
  const term = "Liability is limited to the annual fees."
  input.ledger.terms = [agreed(1, term, liability)]
  input.ledger.rules.push({ kind: "protect", value: "annual fees" })
  input.points = [point("3", "Liability is limited to five times the fees."),
    { ...point(null, "Pay within 40 days."), change: { clause: null, kind: "add", incoming: "Pay within 40 days.", uncertain: true } }]
  const warnings = localWarnings(input)
  for (const kind of ["changed", "protect"]) {
    assert.ok(warnings.some(w => w.kind === kind && w.round === 1 && w.baseline === term && w.item === 1))
  }
  assert.deepEqual(warnings.filter(w => w.item === 2).map(w => w.kind), ["limit", "uncertain"])
  assert.ok(warnings.every(w => w.item === 1 || !w.round))
})

test("NEG-005 treats ambiguous durations, qualifications and changed references as uncertain", () => {
  const input = fixture()
  for (const text of [
    "Pay within forty days.", "Pay within 28 business days.", "Payment after 14 or 25 days except for late delivery.",
    "Платёж в течение 25 рабочих дней.", "Не принимаем оплату через 48 дней.", "21 days under clause 4.",
    "Payment within 21–45 days.", "We cannot accept 60 days.", "Pay in 45 days or pay in 20 days.",
    "Payment terms to follow. Delivery within 45 days.",
  ]) {
    input.points = [point("2.1", text)]
    const warnings = localWarnings(input)
    assert.ok(warnings.some(w => w.kind === "uncertain" && w.round === 2))
    assert.ok(!warnings.some(w => w.kind === "longer" || w.kind === "limit"))
  }
  input.points = [point("3", "Remedy defects within 60 days.")]
  assert.deepEqual(localWarnings(input), [])
})

test("NEG-005 grounds numeric warnings in the payment sentence with a bounded extract and handles bilingual day counts", () => {
  const input = fixture()
  for (const wording of ["Payment in forty (40) calendar days.", "Оплатить в течение 40 (сорока) дней.", "A 40-day payment period."]) {
    input.points = [point("2.1", "Delivery in 70 days. " + "This is context. ".repeat(80) + wording)]
    const warnings = localWarnings(input)
    assert.deepEqual(warnings.map(w => [w.kind, w.days]), [["limit", 40], ["longer", 40]])
    assert.ok(warnings.every(w => w.evidence.length < 200 && w.evidence.includes(wording)))
  }
  input.points = [point("2.1", "Delivery in 70 days. Pay within 14 days.")]
  assert.deepEqual(localWarnings(input).map(w => w.kind), ["changed"])
})

test("NEG-005 compares separate reply paragraphs with their own agreements and keeps unmapped risks visible", () => {
  const input = fixture()
  input.points.push({ ...point("3", "Notify within 40 days."), position: "accept" })
  input.reply = "Пункт 3 нашей редакции · Ответственность\nУведомить за 45 дней.\n\n" +
    "Clause 2.1 in our draft · Payment\nWe propose payment in 28 days.\n\nClause 9\nPayment in 90 days."
  const warnings = localWarnings(input).filter(w => w.source === "reply")
  assert.deepEqual(warnings.map(w => [w.kind, w.item, w.days]), [
    ["longer", 1, 28], ["limit", null, 90], ["uncertain", null, 90],
  ])
})
