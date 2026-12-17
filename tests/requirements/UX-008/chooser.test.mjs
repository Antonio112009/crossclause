// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-008 authorised creation chooser shows scoped choices, scoped recents and safe cancellation", () =>
  runBrowserFixture("tests/requirements/UX-008/chooser-browser.mjs"))
