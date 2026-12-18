// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-005 Home rechecks isolation and project access on navigation and opens fixed revisions", () =>
  runBrowserFixture("tests/requirements/UX-005/activity-browser.mjs"))
