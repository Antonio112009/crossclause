// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-004 control whole document review, settle invalid replies and accept or decline only intact, current groups", () =>
  runBrowserFixture("tests/requirements/AST-004/groups-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-review-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
