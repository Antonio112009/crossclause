// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-013 an internal note holds the original wording of a saved selection", () =>
  runBrowserFixture("tests/requirements/DOC-013/selected-wording-browser.mjs"))
