// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-006 SIM-003 SIM-005 local scenarios retain the reference, mark saved changes and recheck only when enabled", () =>
  runBrowserFixture("tests/requirements/SIM-006/library-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_DISPUTE_SIMULATION: "0",
    CROSSCLAUSE_OPENAI_API_KEY: "", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
