// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 saved check outcomes appear once for their requester and follow the current project grant", () =>
  runBrowserFixture("tests/requirements/COL-005/check-runs-browser.mjs"))
