// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-004 resolve only selected agreed conflicts as one attributed revision and recheck once after commitment", () =>
  runBrowserFixture("tests/requirements/AST-004/deal-resolution-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_DEAL_CONSISTENCY: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-deal-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
