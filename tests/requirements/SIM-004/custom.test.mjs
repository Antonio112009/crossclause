// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-004 reviewed custom checks run locally beside catalogue rules and retain their original evidence", () =>
  runBrowserFixture("tests/requirements/SIM-004/custom-postgres.mjs"))
