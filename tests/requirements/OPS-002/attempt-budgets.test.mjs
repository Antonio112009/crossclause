// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 an outsider's failed attempts never block another account's sign-in, second factor or sign-out", () =>
  runBrowserFixture("tests/requirements/OPS-002/attempt-budgets-browser.mjs"))
