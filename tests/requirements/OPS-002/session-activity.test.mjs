// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 activity renews the session while an idle open tab does not in Chromium", () =>
  runBrowserFixture("tests/requirements/OPS-002/session-activity-browser.mjs"))
