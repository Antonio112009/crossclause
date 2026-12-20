// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { diffClauseWording } from "../../../src/lib/clause-wording-diff.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-004 compares fixed revisions and restores the original as a new attributed save", () =>
  runBrowserFixture("tests/requirements/DOC-004/compare-browser.mjs"))

test("DOC-004 short edits retain highlights across scheduling pauses within the edit bound", ({ mock }) => {
  let time = 0
  mock.method(Date, "now", () => {
    time += 20
    return time
  })

  const parts = diffClauseWording("Pay in 30 days.", "Pay in 45 days.")
  assert.deepEqual(parts?.filter(part => part.removed).map(part => part.value), ["30"])
  assert.deepEqual(parts?.filter(part => part.added).map(part => part.value), ["45"])
  assert.equal(diffClauseWording("left ".repeat(128), "right ".repeat(132)), undefined)
})
