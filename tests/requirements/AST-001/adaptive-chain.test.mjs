// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 revise a private review without replaying work, exceeding the cumulative budget or reviving superseded steps", () =>
  runBrowserFixture("tests/requirements/AST-001/adaptive-chain-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-plan-key",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
