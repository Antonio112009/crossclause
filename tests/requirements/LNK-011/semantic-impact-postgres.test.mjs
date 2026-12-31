// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-011 hidden effects require one priced approval for the exact edits and current agreements", () =>
  runBrowserFixture("tests/requirements/LNK-011/semantic-impact-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-dependency-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
