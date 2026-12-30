// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("MDL-002 task routes use only the confirmed input once and retain reservations for uncertain calls", () =>
  runBrowserFixture("tests/requirements/MDL-002/routing-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-routing-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
