// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-006 keyboard traversal, desktop collapse and narrow touch keep the active clause and text position", () =>
  runBrowserFixture("tests/requirements/UX-006/outline-browser.mjs"))
