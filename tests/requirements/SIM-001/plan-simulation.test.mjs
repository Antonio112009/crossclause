// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 SIM-001 SIM-002 pause a mixed plan before each independent round and assessment", () =>
  runBrowserFixture("tests/requirements/SIM-001/plan-simulation-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_DISPUTE_SIMULATION: "1",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-plan-simulation", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    CROSSCLAUSE_CHAT_MODELS: "[]",
  }))

test("AST-001 SIM-001 complete a staged dispute and local check in one private browser answer", () =>
  runBrowserFixture("tests/requirements/SIM-001/plan-simulation-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_DISPUTE_SIMULATION: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-simulation-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("../SIM-002/simulation-fixture.mjs", import.meta.url).href]
      .filter(Boolean).join(" "),
  }))
