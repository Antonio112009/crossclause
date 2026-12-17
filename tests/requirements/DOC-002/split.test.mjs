// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 splitting a saved clause preserves wording, references and one undo step", () =>
  runBrowserFixture("tests/requirements/DOC-002/split-browser.mjs"))
