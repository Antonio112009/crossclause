// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 saved revisions trigger bounded private checks, skip approved replays and stop on withdrawal", () =>
  runBrowserFixture("tests/requirements/AST-001/watch-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-watch-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
