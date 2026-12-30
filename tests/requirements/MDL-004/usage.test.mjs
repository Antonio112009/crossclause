// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("MDL-004 owner reports reconcile mixed, outstanding and legacy calls after withdrawal and project deletion", () =>
  runBrowserFixture("tests/requirements/MDL-004/usage-postgres.mjs"))
