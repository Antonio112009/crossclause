// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-013 and SIM-003 save coordinated changes atomically and recheck only the approved new revision once", () =>
  runBrowserFixture("tests/requirements/REV-013/strengthening-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-replay-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
