// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-005 reviewers see missing-clause notes for the selected revision with original links", () =>
  runBrowserFixture("tests/requirements/DOC-005/removed-notes-browser.mjs"))
