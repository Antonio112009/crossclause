// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseWorkspaceSearch, searchQueryLimit } from "../../../src/lib/workspace-search.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-009 query parsing distinguishes words from a complete quoted phrase", () => {
  assert.deepEqual(parseWorkspaceSearch(" delivery terms "), { text: "delivery terms", phrase: false })
  assert.deepEqual(parseWorkspaceSearch(' "delivery terms" '), { text: "delivery terms", phrase: true })
  for (const value of ["", '" "', "-!", "bad\0term", "a".repeat(searchQueryLimit + 1), null]) {
    assert.equal(parseWorkspaceSearch(value), null)
  }
})

test("LNK-009 search locates exact saved clauses and hides internal notes from readers in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-009/search-browser.mjs"))
