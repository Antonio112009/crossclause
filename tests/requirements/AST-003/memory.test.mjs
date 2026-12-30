// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-003 selected memories bind preview, dispatch and history without leaking the source or stale facts", () =>
  runBrowserFixture("tests/requirements/AST-003/memory-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-memory-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
