// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-005 organisation activity opens fixed revisions and excludes unassigned projects and isolated Home content", () =>
  runBrowserFixture("tests/requirements/UX-005/activity-browser.mjs"))
