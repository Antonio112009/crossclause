// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-006 + and @ inspect saved sources and add only the confirmed reference", () =>
  runBrowserFixture("tests/requirements/AST-006/picker-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
