// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 preserve private distinct playbook checks and retire superseded offers and withdrawn evidence", () =>
  runBrowserFixture("tests/requirements/AST-001/records-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-records-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
