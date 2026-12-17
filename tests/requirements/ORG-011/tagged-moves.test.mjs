// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-011 a tagged contract keeps open tabs and references through nested moves and stays read-only when archived", () =>
  runBrowserFixture("tests/requirements/ORG-011/tagged-moves-browser.mjs"))
