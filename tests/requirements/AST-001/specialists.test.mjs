// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 price and run all eight checks with independent data and approvals in one conversation", () =>
  runBrowserFixture("tests/requirements/AST-001/specialists-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "1", CROSSCLAUSE_LEGAL_RESEARCH: "1",
    CROSSCLAUSE_DISPUTE_SIMULATION: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-specialist-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
