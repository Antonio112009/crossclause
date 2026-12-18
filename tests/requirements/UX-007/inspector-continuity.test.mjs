// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-007 restores unsaved drafting tools after nested links and keeps them scoped to the current workspace", () =>
  runBrowserFixture("tests/requirements/UX-007/inspector-continuity-browser.mjs"))
