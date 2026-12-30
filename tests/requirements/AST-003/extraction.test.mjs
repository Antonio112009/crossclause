// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-003 extract only approved party statements and withhold stale, revoked or unsupported replies", () =>
  runBrowserFixture("tests/requirements/AST-003/extraction-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-extraction-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
