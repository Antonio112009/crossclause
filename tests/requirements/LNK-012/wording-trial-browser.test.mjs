// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-012 try a delivery deadline locally, inspect a hidden conflict and leave both maps and the agreement intact", () =>
  runBrowserFixture("tests/requirements/LNK-012/wording-trial-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-trial-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./wording-trial-browser-fixture.mjs", import.meta.url).href]
      .filter(Boolean).join(" "),
  }))
