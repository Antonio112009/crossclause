// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 adjacent clause merges preserve body order, explicit link decisions and a single undo", () =>
  runBrowserFixture("tests/requirements/DOC-002/merge-browser.mjs"))
