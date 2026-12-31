// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 enforce priced schedule approvals, standing authority and monthly limits across replacement rules", () =>
  runBrowserFixture("tests/requirements/AST-005/schedule-paid.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-schedule-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
