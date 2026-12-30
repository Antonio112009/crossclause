// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-003 semantic review honours the saved wording, active rule, exact approval, access and budget", () =>
  runBrowserFixture("tests/requirements/SIM-003/semantic-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-semantic-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
