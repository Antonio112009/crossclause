// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 metered private suggestions become attributed team proposals only on explicit, repeatable decisions", () =>
  runBrowserFixture("tests/requirements/AST-001/agent-decisions-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-agent-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
