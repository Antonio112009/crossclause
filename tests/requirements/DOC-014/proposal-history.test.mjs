// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-014 accepted proposals appear as one attributed edit with fixed revisions and reader access", () =>
  runBrowserFixture("tests/requirements/DOC-014/proposal-history-browser.mjs"))
