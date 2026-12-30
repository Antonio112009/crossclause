// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("NEG-004 NEG-005 keep agreed terms through a second offer, check the letter and expose only selected strategy data", () =>
  runBrowserFixture("tests/requirements/NEG-004/history-browser.mjs", {
    ...process.env, CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-strategy-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./history-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
