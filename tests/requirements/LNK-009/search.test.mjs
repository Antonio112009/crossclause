// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseWorkspaceSearch, parseWorkspaceSearchDates, searchQueryLimit } from "../../../src/lib/workspace-search.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-009 query parsing distinguishes words from a complete quoted phrase", () => {
  assert.deepEqual(parseWorkspaceSearch(" delivery terms "), { text: "delivery terms", phrase: false })
  assert.deepEqual(parseWorkspaceSearch(' "delivery terms" '), { text: "delivery terms", phrase: true })
  for (const value of ["", '" "', "-!", "bad\0term", "a".repeat(searchQueryLimit + 1), null]) {
    assert.equal(parseWorkspaceSearch(value), null)
  }
})

test("LNK-009 dates require a real calendar date and an ordered range", () => {
  assert.deepEqual(parseWorkspaceSearchDates(null, ""), { start: null, end: null })
  assert.deepEqual(parseWorkspaceSearchDates("2024-02-29", "2024-02-29"), { start: "2024-02-29", end: "2024-02-29" })
  assert.deepEqual(parseWorkspaceSearchDates(null, "2024-02-29"), { start: null, end: "2024-02-29" })
  assert.equal(parseWorkspaceSearchDates("2026-02-29", null), undefined)
  assert.equal(parseWorkspaceSearchDates("2026-03-01", "2026-02-28"), undefined)
  assert.equal(parseWorkspaceSearchDates("2026-03-01T00:00:00Z", null), undefined)
})

test("LNK-009 search opens exact clauses and questions while hiding private discussions from readers in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-009/search-browser.mjs"))

test("LNK-009 private drafting decisions use the exact current event and respect the project grant", () =>
  runBrowserFixture("tests/requirements/LNK-009/drafting-decision-search-browser.mjs"))

test("LNK-009 linked definitions use the saved contract, scope and exact revision", () =>
  runBrowserFixture("tests/requirements/LNK-009/linked-definitions-browser.mjs"))

test("LNK-009 clause rationale search opens the exact active entry under current access", () =>
  runBrowserFixture("tests/requirements/LNK-009/clause-rationale-search-browser.mjs"))

test("LNK-009 record dates, contract filters, removed clauses and combined scope follow the search rules", () =>
  runBrowserFixture("tests/requirements/LNK-009/search-rules-browser.mjs"))
