// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clientDraftFromEditor, readDraft } from "../../../src/lib/contract.ts"
import { reconcileDraft, withoutStaleVariableUpdates } from "../../../src/lib/draft-merge.ts"
import { previewHistoricalUndo } from "../../../src/lib/historical-undo.ts"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 a saved text field has one value across its uses and renders as ordinary text", () => {
  const draft = structuredClone(readDraft(null))
  const field = { id: "72b01fc7-2e60-4879-b3f0-219debf797e5", name: "Delivery contact", value: "Sample Duty Officer" }
  for (const id of ["services", "payment"]) {
    draft.clauses[id].content[0].content = [{ type: "textVariable", attrs: { ...field } }]
  }
  const recovered = readDraft(JSON.stringify({ version: 3, ...draft }))
  const file = clientDraftFromEditor(recovered, { title: "Test", supplier: "", client: "" })
  for (const id of ["services", "payment"]) {
    const run = file.clauses.find(clause => clause.id === id).blocks[0].content[0]
    assert.deepEqual(run, { kind: "text", text: field.value, marks: [] })
    assert.deepEqual(recovered.clauses[id].content[0].content[0].attrs, field)
  }
  draft.clauses.payment.content[0].content[0].attrs.value = "Another contact"
  assert.throws(() => readDraft(JSON.stringify({ version: 3, ...draft })), /Conflicting text variable values/)
})

const field = { id: "72b01fc7-2e60-4879-b3f0-219debf797e5", name: "Delivery contact", value: "Sample Duty Officer" }
const use = value => ({ type: "textVariable", attrs: { ...field, value } })
const text = value => ({ type: "text", text: value })

function originalDraft() {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.content[0].content = [use(field.value)]
  return draft
}

test("TPL-004 a saved value update also applies to a use inserted on a concurrent draft", () => {
  const base = originalDraft()
  const mine = structuredClone(base)
  const saved = structuredClone(base)
  mine.clauses.services.content[0].content = [use("Revised Contact"), text(" by appointment")]
  saved.clauses.payment.content[0].content = [text("Contact "), use(field.value)]
  const result = reconcileDraft(base, mine, saved, { clauses: {} })
  assert.deepEqual(result.variableConflicts, [])
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(result.draft.clauses.services.content[0].content, [use("Revised Contact"), text(" by appointment")])
  assert.deepEqual(result.draft.clauses.payment.content[0].content, [text("Contact "), use("Revised Contact")])

  const inverse = previewHistoricalUndo(base, mine, result.draft)
  assert.equal(inverse.status, "ready")
  assert.equal(draftTextVariables(inverse.draft).get(field.id).value, field.value)
  assert.deepEqual(inverse.draft.clauses.payment.content[0].content, [text("Contact "), use(field.value)])
})

test("TPL-004 shared value conflicts use one choice while unrelated edits remain", () => {
  const base = originalDraft()
  const mine = structuredClone(base)
  const saved = structuredClone(base)
  mine.clauses.services.content[0].content = [use("Mine"), text(" after 9")]
  saved.clauses.services.content[0].content = [use("Saved")]
  saved.clauses.payment.content[0].content = [use("Saved"), text(" before 3")]
  const open = reconcileDraft(base, mine, saved, { clauses: {} })
  assert.equal(open.draft, undefined)
  assert.deepEqual(open.conflicts, [])
  assert.deepEqual(open.variableConflicts, [{
    id: field.id, base: field, mine: { ...field, value: "Mine" }, saved: { ...field, value: "Saved" },
  }])
  for (const [side, value] of [["mine", "Mine"], ["saved", "Saved"]]) {
    const { draft } = reconcileDraft(base, mine, saved, { clauses: {}, variables: { [field.id]: side } })
    assert.deepEqual(draft.clauses.services.content[0].content, [use(value), text(" after 9")])
    assert.deepEqual(draft.clauses.payment.content[0].content, [use(value), text(" before 3")])
    assert.equal(draftTextVariables(draft).get(field.id).value, value)
  }
  const inverse = previewHistoricalUndo(base, mine, saved)
  assert.equal(inverse.status, "conflict")
  assert.equal(inverse.variables[0].id, field.id)
})

test("TPL-004 a value chosen before a colleague changed or removed a clause using it is restored", () => {
  const base = originalDraft()
  base.clauses.payment.content[0].content = [use(field.value), text(" before 3")]
  const mine = structuredClone(base)
  mine.clauses.services.content[0].content = [use("Revised Contact"), text(" by appointment")]
  mine.clauses.payment.content[0].content = [use("Revised Contact"), text(" before 3")]
  const removed = structuredClone(base)
  removed.order = removed.order.filter(id => id !== "payment")
  delete removed.clauses.payment
  const reworded = structuredClone(base)
  reworded.clauses.payment.content[0].content = [use(field.value), text(" before 4")]
  for (const saved of [removed, reworded]) {
    const update = withoutStaleVariableUpdates(base, mine, saved)
    assert.deepEqual(update.restored, [field])
    const { draft } = reconcileDraft(base, update.draft, saved, { clauses: {} })
    assert.equal(draftTextVariables(draft).get(field.id).value, field.value)
    assert.deepEqual(draft.clauses.services.content[0].content, [use(field.value), text(" by appointment")])
    assert.deepEqual(draft.clauses.payment, saved.clauses.payment)
  }

  const elsewhere = structuredClone(base)
  const unused = base.order.find(id => !["services", "payment"].includes(id))
  elsewhere.clauses[unused].content[0].content = [text("Contact "), use(field.value)]
  assert.deepEqual(withoutStaleVariableUpdates(base, mine, elsewhere).restored, [])

  // A further use inside a clause the update already covered counts as a change to that clause.
  const repeated = structuredClone(base)
  repeated.clauses.payment.content[0].content.push(text(" or "), use(field.value))
  assert.deepEqual(withoutStaleVariableUpdates(base, mine, repeated).restored, [field])

  // Undoing an earlier update follows the same rule.
  const updated = { ...field, value: "Revised Contact" }
  const later = structuredClone(mine)
  later.clauses.payment.content[0].content.push(text(" sharp"))
  const undone = withoutStaleVariableUpdates(mine, base, later)
  assert.deepEqual(undone.restored, [updated])
  assert.equal(draftTextVariables(undone.draft).get(field.id).value, updated.value)

  const rival = structuredClone(base)
  for (const id of ["services", "payment"]) rival.clauses[id].content[0].content[0] = use("Saved")
  assert.deepEqual(withoutStaleVariableUpdates(base, mine, rival).restored, [])
  assert.equal(reconcileDraft(base, mine, rival, { clauses: {} }).variableConflicts.length, 1)
})

test("TPL-004 the editor reuses text fields and copies an authorised snapshot label into client exports", () =>
  runBrowserFixture("tests/requirements/TPL-004/text-variables-browser.mjs"))
