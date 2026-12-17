// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-001 editor appearance preserves text, selection, governing law and print colours", () =>
  runBrowserFixture("tests/requirements/UX-001/appearance-browser.mjs"))
