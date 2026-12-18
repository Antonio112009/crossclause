// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-004 keyboard and touch commands preserve focus, permissions, saved revisions and unsaved edits", () =>
  runBrowserFixture("tests/requirements/UX-004/commands-browser.mjs"))
