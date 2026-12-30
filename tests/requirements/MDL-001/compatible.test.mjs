// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("MDL-001 only explicitly approved compatible connections receive the selected request with their own price, depth and key", () =>
  runBrowserFixture("tests/requirements/MDL-001/compatible-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-builtin-key",
    CROSSCLAUSE_CHAT_KEY_FIXTURE: "synthetic-compatible-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
