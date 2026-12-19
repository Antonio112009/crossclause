// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 splitting a saved clause redirects chosen references atomically and rejects stale review", () =>
  runBrowserFixture("tests/requirements/DOC-002/split-browser.mjs"))
