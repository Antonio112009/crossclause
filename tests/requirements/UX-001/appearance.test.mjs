// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-001 English and Russian editor appearance preserve selection, governing law and client copies", () =>
  runBrowserFixture("tests/requirements/UX-001/appearance-browser.mjs"))
