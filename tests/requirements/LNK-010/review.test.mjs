// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-010 review, cancel, confirm and undo moves from the outline, keyboard and sheet", () =>
  runBrowserFixture("tests/requirements/LNK-010/review-browser.mjs"))
