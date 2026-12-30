// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-008 select only eligible versions and confirmed terms, recheck changing sources and current editor access", () =>
  runBrowserFixture("tests/requirements/LAW-008/sources-postgres.mjs", {
    ...process.env, CROSSCLAUSE_DEAL_CONSISTENCY: "1", CROSSCLAUSE_NEGOTIATION: "1",
  }))
