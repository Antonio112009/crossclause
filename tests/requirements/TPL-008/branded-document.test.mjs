// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 a branded document keeps its numbering, references, contents and page totals after a section is inserted", () =>
  runBrowserFixture("tests/requirements/TPL-008/branded-document-browser.mjs"))
