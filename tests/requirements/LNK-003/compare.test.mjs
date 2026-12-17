// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-003 compares saved clauses side by side and checks both source grants", () =>
  runBrowserFixture("tests/requirements/LNK-003/compare-browser.mjs"))
