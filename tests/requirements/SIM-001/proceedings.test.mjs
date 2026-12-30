// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-001 SIM-002 reserve independent rounds once, resume only missing positions and respect human authorship", () =>
  runBrowserFixture("tests/requirements/SIM-001/proceedings-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_DISPUTE_SIMULATION: "1",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-simulation-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
