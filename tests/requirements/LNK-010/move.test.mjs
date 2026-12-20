// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { changeClauseDepth, clauseOutline } from "../../../src/lib/clause-hierarchy.ts"
import { changedMoveReferences, placeClauseBranch } from "../../../src/lib/clause-move.ts"
import { moveClause, readDraft } from "../../../src/lib/contract.ts"

test("LNK-010 dragging clause 4 above 3 matches the keyboard move and keeps the original intact", () => {
  const draft = readDraft(null)
  const original = structuredClone(draft)
  const next = placeClauseBranch(draft, "payment", "acceptance", "before")
  assert.deepEqual(next, moveClause(draft, "payment", -1))
  assert.deepEqual(changedMoveReferences(draft, next).map(c => [c.source, c.before, c.after]),
    [["payment", "Clause 3", "Clause 4"]])
  assert.deepEqual(draft, original)
  assert.deepEqual(placeClauseBranch(next, "payment", "acceptance", "after"), original)
})

test("LNK-010 a branch cannot land inside itself and a retry moves all children together", () => {
  const draft = changeClauseDepth(readDraft(null), "payment", 1)
  for (const id of ["payment", "acceptance", "clause-missing"]) {
    assert.equal(placeClauseBranch(draft, "acceptance", id, "after"), undefined)
  }
  assert.equal(placeClauseBranch(draft, "acceptance", "confidentiality", "before"), undefined)
  const next = placeClauseBranch(draft, "acceptance", "termination", "after")
  assert.deepEqual(next.order.slice(-2), ["acceptance", "payment"])
  assert.equal(clauseOutline(next).get("payment").number, "5.1")
  assert.equal(changedMoveReferences(draft, next)[0].after, "Clause 5")
  const promoted = placeClauseBranch(next, "payment", "acceptance", "after")
  assert.deepEqual(promoted.order, next.order)
  assert.equal(clauseOutline(promoted).get("payment").number, 6)
  assert.deepEqual(changedMoveReferences(next, promoted), [])
})

test("LNK-010 compare each displayed occurrence in tables, including displaced and nested targets", () => {
  const draft = structuredClone(readDraft(null))
  const ref = (target, wording) => ({ type: "reference", attrs: { target, wording } })
  draft.clauses.termination.content.push({ type: "table", content: [{ type: "tableRow", content: [
    { type: "tableCell", content: [{ type: "paragraph", content: [
      ref("payment"), ref("payment", "agreed fees"), ref("acceptance"), ref("payment"), ref("clause-missing"),
    ] }] },
  ] }] })
  const next = placeClauseBranch(draft, "payment", "acceptance", "before")
  const changes = changedMoveReferences(draft, next).filter(c => c.source === "termination")
  assert.deepEqual(changes.map(c => [c.paragraph, c.inline, c.before, c.after]), [
    [1, 0, "Clause 4", "Clause 3"], [1, 2, "Clause 3", "Clause 4"], [1, 3, "Clause 4", "Clause 3"],
  ])
  assert.match(changes[0].passage, /agreed fees/)
  const nested = changeClauseDepth(draft, "payment", 1)
  assert.deepEqual(changedMoveReferences(draft, nested).map(c => c.after), ["Clause 3.1", "Clause 3.1"])
})

test("LNK-010 an unchanged defined term alone requires no review", () => {
  const draft = readDraft(null)
  const next = moveClause(draft, "definitions", 1)
  assert.deepEqual(changedMoveReferences(draft, next), [])
})
