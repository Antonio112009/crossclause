// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-020 counts links to removed clauses, opens their clauses and hides inaccessible destinations", () =>
  runBrowserFixture("tests/requirements/UX-020/broken-links-browser.mjs"))
