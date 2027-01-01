// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 project automation checks new and edited agreements once, scopes risk alerts and enforces spending limits", () =>
  runBrowserFixture("tests/requirements/AST-001/automation-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-automation-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
