// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { changeClauseDepth, clauseOutline, clauseWithParent } from "../../../src/lib/clause-hierarchy.ts"
import { addClause, moveClause, readDraft, removeClause } from "../../../src/lib/contract.ts"
import { reconcileDraft } from "../../../src/lib/draft-merge.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const roundTrip = (draft, version = 3) => readDraft(JSON.stringify({ version, ...draft }))
const branch = () => {
  const parent = changeClauseDepth(readDraft(null), "services", 1)
  const sibling = changeClauseDepth(parent, "acceptance", 1)
  return changeClauseDepth(sibling, "acceptance", 1)
}

test("DOC-002 older drafts stay flat and invalid clause parents cannot be saved", () => {
  const flat = readDraft(null)
  assert.deepEqual(roundTrip(flat, 1), flat)
  assert.deepEqual(roundTrip(flat, 2), flat)
  const nested = branch()
  assert.deepEqual(roundTrip(nested), nested)
  const invalid = structuredClone(nested)
  invalid.clauses.services.attrs.parent = "clause-00000000-0000-4000-8000-000000000001"
  assert.throws(() => roundTrip(invalid), /Invalid clause hierarchy/)
  invalid.clauses.services.attrs.parent = "acceptance"
  assert.throws(() => roundTrip(invalid), /Invalid clause hierarchy/)
  invalid.clauses.services.attrs.parent = "definitions"
  invalid.order.splice(1, 0, invalid.order.splice(3, 1)[0])
  assert.throws(() => roundTrip(invalid), /Invalid clause hierarchy/)
})

test("DOC-002 subtrees move as a unit and removing a heading promotes its immediate children", () => {
  const nested = branch()
  assert.equal(clauseOutline(nested).get("acceptance").number, "1.1.1")
  assert.equal(moveClause(nested, "acceptance", 1), undefined)
  const moved = moveClause(nested, "definitions", 1)
  assert.deepEqual(moved.order.slice(0, 4), ["payment", "definitions", "services", "acceptance"])
  assert.equal(clauseOutline(moved).get("acceptance").number, "2.1.1")
  const promoted = changeClauseDepth(moved, "services", -1)
  assert.equal(clauseOutline(promoted).get("acceptance").number, "3.1")
  const addedId = "clause-00000000-0000-4000-8000-000000000002"
  const inserted = addClause(moved, "services", addedId, "An additional subclause")
  assert.deepEqual(inserted.order.slice(0, 5), ["payment", "definitions", "services", "acceptance", addedId])
  assert.equal(clauseOutline(inserted).get(addedId).number, "2.2")
  const removed = removeClause(inserted, "definitions")
  assert.equal(clauseOutline(removed).get("services").parent, null)
  assert.equal(clauseOutline(removed).get("acceptance").number, "2.1")
  assert.equal(clauseOutline(removed).get(addedId).number, 3)
  assert.deepEqual(removed.clauses.acceptance, nested.clauses.acceptance)
})

test("DOC-002 co-editing combines wording and hierarchy and requires a choice for cyclic placement", () => {
  const before = readDraft(null)
  const nested = changeClauseDepth(before, "services", 1)
  const renamed = structuredClone(before)
  renamed.clauses.services.attrs = { title: "Revised scope" }
  const combined = reconcileDraft(before, nested, renamed, { clauses: {} })
  assert.equal(combined.draft.clauses.services.attrs.title, "Revised scope")
  assert.equal(clauseOutline(combined.draft).get("services").number, "1.1")
  const swapped = moveClause(before, "services", -1)
  const reverse = changeClauseDepth(swapped, "definitions", 1)
  const added = "clause-00000000-0000-4000-8000-000000000003"
  const withAdded = addClause(nested, "services", added, "Independent subclause")
  assert.deepEqual(withAdded.clauses[added], clauseWithParent(withAdded.clauses[added], "definitions"))
  const conflict = reconcileDraft(before, withAdded, reverse, { clauses: {} })
  assert.equal(conflict.orderConflict, true)
  assert.equal(conflict.draft, undefined)
  for (const [order, root] of [["mine", "definitions"], ["saved", "services"]]) {
    const chosen = reconcileDraft(before, withAdded, reverse, { order, clauses: {} })
    assert.deepEqual(roundTrip(chosen.draft), chosen.draft)
    assert.equal(chosen.draft.order[0], root)
    assert.equal(chosen.draft.clauses[added].attrs.title, "Independent subclause")
  }
})

test("DOC-002 browser retains edited branch anchors, history and client copy numbering", () =>
  runBrowserFixture("tests/requirements/DOC-002/hierarchy-browser.mjs"))
