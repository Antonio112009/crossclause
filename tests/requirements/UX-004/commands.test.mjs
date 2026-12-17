// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-004 desktop shortcuts and tablet commands preserve focus and open scoped project search", () =>
  runBrowserFixture("tests/requirements/UX-004/commands-browser.mjs"))
