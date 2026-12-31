// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 private background steps fence competing dispatches and stop on stale, expired or interrupted work", () =>
  runBrowserFixture("tests/requirements/AST-005/background-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
