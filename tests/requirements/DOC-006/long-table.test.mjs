// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-006 a long table remains editable in Word and spans multiple print pages", () =>
  runBrowserFixture("tests/requirements/DOC-006/long-table-browser.mjs"))
