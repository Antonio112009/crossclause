// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { reconcileDraft, sameDraft } from "../../src/lib/draft-merge.ts"

const clause = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const base = {
  order: ["definitions", "services", "payment"],
  clauses: {
    definitions: clause("Notice in ten days."),
    services: clause("By bank transfer."),
    payment: clause("Pay £30."),
  },
}

test("COL-003 resolutions carry forward independent changes and require a choice for the price", () => {
  const mine = { ...base, clauses: { ...base.clauses, payment: clause("Pay £45."), definitions: clause("Notice in four days.") } }
  const saved = { ...base, clauses: { ...base.clauses, payment: clause("Pay £60."), services: clause("By card.") } }
  const draft = reconcileDraft(base, mine, saved, { clauses: {} })
  assert.deepEqual(draft.conflicts, ["payment"])
  assert.equal(draft.orderConflict, false)
  assert.equal(draft.draft, undefined)
  const picked = reconcileDraft(base, mine, saved, { clauses: { payment: "mine" } }).draft
  assert.deepEqual(picked.clauses, { payment: mine.clauses.payment, definitions: mine.clauses.definitions, services: saved.clauses.services })
  assert.equal(sameDraft(picked, saved), false)
  assert.equal(sameDraft(reconcileDraft(base, base, saved, { clauses: {} }).draft, saved), true)
})

test("COL-003 deletion against editing is explicit and restoring a clause keeps its original ID", () => {
  const mine = { order: ["definitions", "services"], clauses: { definitions: base.clauses.definitions, services: base.clauses.services } }
  const saved = { ...base, clauses: { ...base.clauses, payment: clause("Pay £60.") } }
  assert.deepEqual(reconcileDraft(base, mine, saved, { clauses: {} }).conflicts, ["payment"])
  assert.deepEqual(reconcileDraft(base, mine, saved, { clauses: { payment: "mine" } }).draft, mine)
  assert.deepEqual(reconcileDraft(base, mine, saved, { clauses: { payment: "saved" } }).draft, saved)
})

test("COL-003 the chosen shared order retains new clauses from both editors", () => {
  const mine = { order: ["payment", "definitions", "services", "acceptance"], clauses: { ...base.clauses, acceptance: clause("Accept by email.") } }
  const saved = { order: ["services", "confidentiality", "definitions", "payment"], clauses: { ...base.clauses, confidentiality: clause("Keep price confidential.") } }
  assert.equal(reconcileDraft(base, mine, saved, { clauses: {} }).orderConflict, true)
  const result = reconcileDraft(base, mine, saved, { order: "mine", clauses: {} }).draft
  assert.deepEqual(result.order, ["payment", "confidentiality", "definitions", "services", "acceptance"])
  assert.deepEqual(result.clauses, { ...mine.clauses, confidentiality: saved.clauses.confidentiality })
})

test("COL-003 three independent replacements inside one paragraph survive in either editor", () => {
  const withPayment = text => ({ ...base, clauses: { ...base.clauses, payment: clause(text) } })
  const original = withPayment("Pay £30. Notice in ten days. Transfer by bank.")
  const mine = withPayment("Pay £45. Notice in ten days. Transfer by card.")
  const saved = withPayment("Pay £30. Notice in five days. Transfer by bank.")
  const expected = withPayment("Pay £45. Notice in five days. Transfer by card.")
  assert(sameDraft(reconcileDraft(original, mine, saved, { clauses: {} }).draft, expected))
  assert(sameDraft(reconcileDraft(original, saved, mine, { clauses: {} }).draft, expected))
})

test("COL-003 different digits of the same monetary amount compete and each choice keeps unrelated spans", () => {
  const withPayment = text => ({ ...base, clauses: { ...base.clauses, payment: clause(text) } })
  const original = withPayment("Pay £1,234.50. Notice in ten days. Transfer by bank.")
  const mine = withPayment("Pay £1,234.51. Notice in ten days. Transfer by card.")
  const saved = withPayment("Pay £1,235.50. Notice in five days. Transfer by bank.")
  const pickMine = reconcileDraft(original, mine, saved, { clauses: { payment: "mine" } })
  const pickSaved = reconcileDraft(original, mine, saved, { clauses: { payment: "saved" } })
  assert.deepEqual(pickMine.conflicts, ["payment"])
  assert(sameDraft(pickMine.draft, withPayment("Pay £1,234.51. Notice in five days. Transfer by card.")))
  assert(sameDraft(pickSaved.draft, withPayment("Pay £1,235.50. Notice in five days. Transfer by card.")))
})

test("COL-003 reconciliation preserves paragraphs, a formatted range and an inline reference", () => {
  const original = structuredClone(base)
  const payment = original.clauses.payment
  payment.content[0].content.push({ type: "hardBreak" }, { type: "reference", attrs: { target: "services" } })
  payment.content.push(clause("Notice in ten days.").content[0])

  const mine = structuredClone(original)
  mine.clauses.payment.content[0].content[0].marks = [{ type: "bold" }]
  const saved = structuredClone(original)
  saved.clauses.payment.content[1] = clause("Notice in five days.").content[0]
  saved.clauses.payment.content.push(clause("Use writing.").content[0])
  const expected = structuredClone(saved)
  expected.clauses.payment.content[0] = mine.clauses.payment.content[0]
  assert(sameDraft(reconcileDraft(original, mine, saved, { clauses: {} }).draft, expected))
})

test("COL-003 simultaneous insertions at the same place require a choice", () => {
  const withPayment = text => ({ ...base, clauses: { ...base.clauses, payment: clause(text) } })
  const mine = withPayment("Pay £30. By card.")
  const saved = withPayment("Pay £30. By transfer.")
  const plan = reconcileDraft(base, mine, saved, { clauses: {} })
  assert.deepEqual(plan.conflicts, ["payment"])
  assert.equal(plan.draft, undefined)
})
