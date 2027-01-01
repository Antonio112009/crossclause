// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-004 playbook repair confirms one attributed change set and separately prices and rechecks the saved revision", () =>
  runBrowserFixture("tests/requirements/AST-004/playbook-repair-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-repair-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
