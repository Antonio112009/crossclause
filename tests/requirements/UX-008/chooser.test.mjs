// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-008 authorised creation chooser shows staged choices, exact recent versions and safe cancellation", () =>
  runBrowserFixture("tests/requirements/UX-008/chooser-browser.mjs"))
