// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 background work survives browser closure, delivers a private decision and honours pause and cancellation", () =>
  runBrowserFixture("tests/requirements/AST-005/background-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-review-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./background-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
