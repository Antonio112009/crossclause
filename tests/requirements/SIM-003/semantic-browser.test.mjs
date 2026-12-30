// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-003 review a starter and a company scenario with revision links and explicit confirmation in both languages", () =>
  runBrowserFixture("tests/requirements/SIM-003/semantic-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-semantic-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./semantic-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
