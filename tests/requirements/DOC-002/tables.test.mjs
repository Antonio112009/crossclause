// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clientDraftFromEditor, readDraft } from "../../../src/lib/contract.ts"
import { newContractTable } from "../../../src/lib/contract-tables.ts"
import { mergeClause } from "../../../src/lib/clause-merge.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 supported tables survive validation and overlapping table edits require a choice", () => {
  const draft = structuredClone(readDraft(null))
  const table = newContractTable(2, 2, true)
  draft.clauses.services.content.push(table)
  const stored = readDraft(JSON.stringify({ version: 3, ...draft }))
  const client = clientDraftFromEditor(stored, { title: "Test", supplier: "", client: "" })
  const block = client.clauses.find(clause => clause.id === "services").blocks.at(-1)
  assert.equal(block.kind, "table")
  assert.deepEqual(block.rows.map(row => row.map(cell => cell.header)), [[true, true], [false, false]])

  const original = stored.clauses.services
  const cell = original.content.at(-1).content[0].content[0]
  assert.equal(Object.getPrototypeOf(cell.attrs), Object.prototype)
  const mine = structuredClone(original)
  const saved = structuredClone(original)
  const update = (clause, wording) => {
    clause.content.at(-1).content[1].content[0].content[0].content = [{ type: "text", text: wording }]
  }
  update(mine, "Mine")
  update(saved, "Saved")
  const result = mergeClause(original, mine, saved)
  assert.deepEqual(result.variants, { mine, saved })
  table.content[0].content[0].attrs = { colspan: 2 }
  assert.throws(() => readDraft(JSON.stringify({ version: 3, ...draft })), /Unsupported contract table/)
})

test("DOC-002 an editable table survives save and exports natively to Word and client preview", () =>
  runBrowserFixture("tests/requirements/DOC-002/tables-browser.mjs"))
