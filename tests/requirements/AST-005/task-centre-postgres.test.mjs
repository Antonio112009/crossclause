// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 the private task centre keeps scoped plan progress and reconciles only the author's live contract calls", () =>
  runBrowserFixture("tests/requirements/AST-005/task-centre-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
