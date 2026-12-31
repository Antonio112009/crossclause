// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 replan only from the approved aggregate signals of the current private review", () =>
  runBrowserFixture("tests/requirements/AST-001/adaptive-planner-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-adaptive-planner-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_DISPUTE_SIMULATION: "0",
    CROSSCLAUSE_NEGOTIATION: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
  }))
