// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clauseWithParent } from "../../../src/lib/clause-hierarchy.ts"
import { previewClauseProposalEdits, readDraft, referenceRelationships } from "../../../src/lib/contract.ts"

const base = readDraft(null)
const clause = "definitions"
const baseClause = base.clauses[clause]
const first = { number: 1, clause, baseClause, from: 1, to: 13, original: "Business Day", replacement: "Working Day" }
const second = { number: 2, clause, baseClause, from: 14, to: 19, original: "means", replacement: "is defined as" }

test("DOC-018 preview composes exact selections after a move and preserves unrelated clauses", () => {
  const moved = structuredClone(base)
  moved.order = ["services", "definitions", ...base.order.slice(2)]
  moved.clauses[clause] = clauseWithParent(moved.clauses[clause], "services")
  const before = structuredClone(moved)
  const preview = previewClauseProposalEdits(moved, [second, first])
  assert.equal(preview.status, "ready")
  assert.deepEqual(preview.numbers, [1, 2])
  assert.deepEqual(preview.draft.order, moved.order)
  assert.equal(preview.draft.clauses.definitions.attrs.parent, "services")
  assert.match(preview.draft.clauses.definitions.content[0].content[0].text, /^Working Day is defined as a day/)
  assert.deepEqual(preview.draft.clauses.payment, moved.clauses.payment)
  assert.deepEqual(referenceRelationships(preview.draft.clauses.acceptance), referenceRelationships(moved.clauses.acceptance))
  assert.deepEqual(moved, before)
})

test("DOC-018 preview finds every overlapping or stale selection and keeps the original draft intact", () => {
  const overlapping = [
    { ...first, number: 3, from: 10, to: 19, original: "Day means" },
    { ...first, number: 4, from: 14, to: 21, original: "means a" },
  ]
  const invalid = { ...first, number: 5, original: "Another Term" }
  assert.deepEqual(previewClauseProposalEdits(base, [first, second, ...overlapping, invalid]),
    { status: "conflict", changed: [5], overlapping: [1, 2, 3, 4] })
  const changed = structuredClone(base)
  const text = changed.clauses[clause].content[0].content[0]
  text.text = text.text.replace("England", "Wales")
  assert.deepEqual(previewClauseProposalEdits(changed, [first, second]), { status: "conflict", changed: [1, 2], overlapping: [] })
  const missing = { ...base, order: base.order.filter(id => id !== clause) }
  assert.deepEqual(previewClauseProposalEdits(missing, [first]), { status: "conflict", changed: [1], overlapping: [] })
  const adjacent = { ...second, from: 13, original: " means", replacement: " is" }
  assert.equal(previewClauseProposalEdits(base, [first, adjacent]).status, "ready")
  assert.deepEqual(previewClauseProposalEdits(base, [first, first]), { status: "invalid" })
})

test("DOC-018 confirm three proposals in one attributed revision while holding the fourth", async () => {
  const { runBrowserFixture } = await import("../../browser/run-fixture.mjs")
  await runBrowserFixture("tests/requirements/DOC-018/proposal-decisions-browser.mjs")
})
