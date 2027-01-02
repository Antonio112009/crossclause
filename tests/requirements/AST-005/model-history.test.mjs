// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const environment = {
  ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-history-key",
  CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
}

test("AST-005 private model history requires an explicit, current preview of at most six eligible exchanges", () =>
  runBrowserFixture("tests/requirements/AST-005/model-history-postgres.mjs", environment))

test("AST-005 and OPS-008 separate drafting questions from Agent edits throughout follow-up history", () =>
  runBrowserFixture("tests/requirements/AST-005/drafting-history-postgres.mjs", environment))
