// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-017 restores each tab’s caret, inspector and view and drops stale offsets after a revision change", () =>
  runBrowserFixture("tests/requirements/UX-017/restore-tabs-browser.mjs"))
