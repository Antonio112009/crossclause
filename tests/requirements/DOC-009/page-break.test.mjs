// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-009 a saved manual page break creates a second printed page and a native Word break", () =>
  runBrowserFixture("tests/requirements/DOC-009/page-break-browser.mjs"))
