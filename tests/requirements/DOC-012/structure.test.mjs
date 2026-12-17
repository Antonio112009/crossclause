// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-012 structure navigation preserves the text view and saves only actual clause moves", () =>
  runBrowserFixture("tests/requirements/DOC-012/structure-browser.mjs"))
