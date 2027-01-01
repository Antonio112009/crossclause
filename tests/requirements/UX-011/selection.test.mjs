// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-011 quote from the sheet or focus an unsent local or model question", () =>
  runBrowserFixture("tests/requirements/UX-011/selection-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("../AST-006/transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
