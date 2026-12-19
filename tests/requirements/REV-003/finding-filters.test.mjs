// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-003 triage combines responsibility filters and preserves saved evidence in the complete report", () =>
  runBrowserFixture("tests/requirements/REV-003/finding-filters-browser.mjs"))
