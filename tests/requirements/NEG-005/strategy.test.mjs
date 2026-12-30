// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("NEG-005 minimise strategy data, authorise the exact review and withhold stale paid answers", () =>
  runBrowserFixture("tests/requirements/NEG-005/strategy-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-negotiation-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
