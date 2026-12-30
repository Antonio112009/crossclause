// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-005 inspect a conflict and its history, adopt a correction and recheck two agreements at the quoted cost", () =>
  runBrowserFixture("tests/requirements/ORG-005/dashboard-browser.mjs"))
