// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { reconcileDraft } from "../../../src/lib/draft-merge.ts"
import "../../prototype/draft-merge.test.mjs"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-003 independent changes converge after reconnecting and competing prices and clause merges require a choice in Chromium", () =>
  runBrowserFixture("tests/requirements/COL-003/co-edit-browser.mjs"))

test("COL-003 resolving a merge conflict keeps the selected set of clauses and independent edits", () => {
  const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
  const body = value => ({ type: "doc", content: [paragraph(value)] })
  const original = { order: ["services", "acceptance", "termination"], clauses: {
    services: body("Supply the goods."), acceptance: body("Agree an inspection date."), termination: body("Give written notice."),
  } }
  const origins = [{ operation: "merge", clause: "services", heading: "Scope of services", source: "acceptance", sourceHeading: "Acceptance" }]
  const merged = { order: ["services", "termination"], clauses: {
    services: { ...original.clauses.services, content: [paragraph("Supply the goods."), paragraph("Agree an inspection date.")], attrs: { origins } },
    termination: body("Give five days’ written notice."),
  } }
  const saved = { ...original, clauses: { ...original.clauses,
    services: { type: "doc", content: [paragraph("Supply the goods."), paragraph("Keep the delivery receipt.")] },
  } }
  const conflict = reconcileDraft(original, merged, saved, { clauses: {} })
  assert.deepEqual(conflict.conflicts, ["services"])
  assert.deepEqual(conflict.mergeGroups.get("services"), ["services", "acceptance"])
  const keepSeparate = reconcileDraft(original, merged, saved, { clauses: { services: "saved" } }).draft
  assert.deepEqual(keepSeparate.order, original.order)
  assert.deepEqual(keepSeparate.clauses.acceptance, original.clauses.acceptance)
  assert.deepEqual(keepSeparate.clauses.services, saved.clauses.services)
  assert.deepEqual(keepSeparate.clauses.termination, merged.clauses.termination)
  const keepMerge = reconcileDraft(original, merged, saved, { clauses: { services: "mine" } }).draft
  assert.deepEqual(keepMerge, merged)

  const removedSeparately = { order: ["services", "termination"], clauses: {
    services: original.clauses.services, termination: original.clauses.termination,
  } }
  const competingRemoval = reconcileDraft(original, merged, removedSeparately, { clauses: {} })
  assert.deepEqual(competingRemoval.mergeGroups.get("services"), ["services", "acceptance"])
  const remove = reconcileDraft(original, merged, removedSeparately, { clauses: { services: "saved" } }).draft
  assert.deepEqual(remove.clauses.services, original.clauses.services)
  assert.equal(remove.clauses.acceptance, undefined)
  assert.deepEqual(remove.clauses.termination, merged.clauses.termination)

  const competingMove = { ...original, order: ["acceptance", "services", "termination"] }
  const moved = reconcileDraft(original, merged, competingMove, { clauses: {} })
  assert.deepEqual(moved.mergeGroups.get("services"), ["services", "acceptance"])
  assert.deepEqual(reconcileDraft(original, merged, competingMove, { clauses: { services: "saved" } }).draft.order, competingMove.order)

  const chained = { order: ["services", "acceptance"], clauses: {
    services: original.clauses.services,
    acceptance: { ...original.clauses.acceptance, attrs: { origins: [{
      operation: "merge", clause: "acceptance", heading: "Acceptance", source: "termination", sourceHeading: "Termination",
    }] }, content: [...original.clauses.acceptance.content, ...original.clauses.termination.content] },
  } }
  const crossing = reconcileDraft(original, merged, chained, { clauses: {} })
  assert.deepEqual(crossing.mergeGroups.get("services"), ["services", "acceptance", "termination"])
  assert.deepEqual(reconcileDraft(original, merged, chained, { clauses: { services: "saved" } }).draft, chained)
  assert.deepEqual(reconcileDraft(original, merged, chained, { clauses: { services: "mine" } }).draft, merged)
})
