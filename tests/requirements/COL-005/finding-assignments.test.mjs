// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 structural finding assignments notify only the current eligible assignee", () =>
  runBrowserFixture("tests/requirements/COL-005/finding-assignments-browser.mjs"))
