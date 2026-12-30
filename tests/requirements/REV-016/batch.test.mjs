// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 memory batches quote the exact chains, meter once and stop safely on failure", () =>
  runBrowserFixture("tests/requirements/REV-016/batch-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-batch-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
