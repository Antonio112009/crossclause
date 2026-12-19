// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-014 editor saves group by clause, session and author with fixed comparisons and snapshot boundaries", () =>
  runBrowserFixture("tests/requirements/DOC-014/edit-groups-browser.mjs"))

test("DOC-014 settings history links to fixed comparisons and hides restricted entries before pagination", () =>
  runBrowserFixture("tests/requirements/DOC-014/settings-history-browser.mjs"))
