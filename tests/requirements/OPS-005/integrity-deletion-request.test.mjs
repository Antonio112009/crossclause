// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 owners confirm eligible check deletions as immutable scoped requests", () =>
  runBrowserFixture("tests/requirements/OPS-005/integrity-deletion-request-browser.mjs"))
