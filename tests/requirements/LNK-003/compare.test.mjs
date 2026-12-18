// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseWorkspaceSearchStarter, parseWorkspaceSearchTag } from "../../../src/lib/workspace-search.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-003 contract tag filtering validates exact normalised labels", () => {
  assert.equal(parseWorkspaceSearchTag("   "), null)
  assert.equal(parseWorkspaceSearchTag("\u00a0"), null)
  assert.equal(parseWorkspaceSearchTag(" Cafe\u0301 "), "Café")
  assert.equal(parseWorkspaceSearchTag("hidden\nline"), undefined)
  assert.equal(parseWorkspaceSearchTag("a".repeat(41)), undefined)
})

test("LNK-003 validates saved source starter choices", () => {
  assert.equal(parseWorkspaceSearchStarter(null), null)
  assert.equal(parseWorkspaceSearchStarter(""), null)
  assert.equal(parseWorkspaceSearchStarter("sow"), "sow")
  assert.equal(parseWorkspaceSearchStarter("custom input"), undefined)
})

test("LNK-003 compares saved clauses, filters by tag and starter and checks source grants", () =>
  runBrowserFixture("tests/requirements/LNK-003/compare-browser.mjs"))
