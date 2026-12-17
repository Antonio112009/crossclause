// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-004 compares fixed revisions and restores the original as a new attributed save", () =>
  runBrowserFixture("tests/requirements/DOC-004/compare-browser.mjs"))
