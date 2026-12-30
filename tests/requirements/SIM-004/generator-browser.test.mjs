// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-004 generate one reviewed company check and reuse it on saved revisions without another model call", () =>
  runBrowserFixture("tests/requirements/SIM-004/generator-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_EXPERIENCE_GENERATOR: "1",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-generator-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./generator-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
