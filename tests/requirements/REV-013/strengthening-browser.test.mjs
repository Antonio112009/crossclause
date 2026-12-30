// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-013 inspect and reject a change set, then apply two clauses and compare the saved revision in Russian", () =>
  runBrowserFixture("tests/requirements/REV-013/strengthening-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-semantic-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("../SIM-003/semantic-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
