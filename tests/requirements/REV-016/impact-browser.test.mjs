// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 correct a private fact, price linked clauses, review evidence and approve two revisions together", () =>
  runBrowserFixture("tests/requirements/REV-016/impact-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-impact-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./impact-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
