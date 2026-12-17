// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-003 schedule links retain exact revisions and use project and archive permissions", () =>
  runBrowserFixture("tests/requirements/ORG-003/schedules-browser.mjs"))
