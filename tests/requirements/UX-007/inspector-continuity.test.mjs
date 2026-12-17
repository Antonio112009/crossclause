// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-007 preserves an unsaved drafting answer when following nested links and resizing", () =>
  runBrowserFixture("tests/requirements/UX-007/inspector-continuity-browser.mjs"))
