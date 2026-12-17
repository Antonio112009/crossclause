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
  assert.deepEqual(draft, { conflicts: ["payment"], orderConflict: false })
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
