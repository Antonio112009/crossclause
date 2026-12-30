// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-004 a private rework note becomes an approved company check with results retained after withdrawal", () =>
  runBrowserFixture("tests/requirements/SIM-004/experience-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_DISPUTE_SIMULATION: "0",
    CROSSCLAUSE_OPENAI_API_KEY: "", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
