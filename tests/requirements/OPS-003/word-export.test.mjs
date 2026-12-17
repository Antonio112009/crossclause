// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-003 Word export history ties the successful request to its actor and fixed revision", () =>
  runBrowserFixture("tests/requirements/OPS-003/word-export-browser.mjs"))
