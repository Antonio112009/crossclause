// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-004 custom scenarios send only the approved description, meter one call and withhold after revocation", () =>
  runBrowserFixture("tests/requirements/SIM-004/generator-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_EXPERIENCE_GENERATOR: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-generator-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
