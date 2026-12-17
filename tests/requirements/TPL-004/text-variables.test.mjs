// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clientDraftFromEditor, readDraft } from "../../../src/lib/contract.ts"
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

test("TPL-004 the editor reuses the value of a text variable in two clauses and exports it", () =>
  runBrowserFixture("tests/requirements/TPL-004/text-variables-browser.mjs"))
