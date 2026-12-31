// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-002 SIM-001 AST-005 assess two private rounds, take one side and reopen the exact dispute from the task centre", () =>
  runBrowserFixture("tests/requirements/SIM-002/simulation-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_DISPUTE_SIMULATION: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-simulation-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./simulation-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
