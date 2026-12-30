// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-017 bind four selected sources to a metered private review and withhold results after edits or revocation", () =>
  runBrowserFixture("tests/requirements/REV-017/deal-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_DEAL_CONSISTENCY: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-deal-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
