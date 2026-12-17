// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-014 version history preserves two authors and omits their names from the client copy", () =>
  runBrowserFixture("tests/requirements/DOC-014/authors-browser.mjs"))
