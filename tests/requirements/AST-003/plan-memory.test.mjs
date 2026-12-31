// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-003 and AST-001 check selected company memory locally and reject foreign or changed evidence", () =>
  runBrowserFixture("tests/requirements/AST-003/plan-memory-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_SEMANTIC_REVIEW: "0",
  }))
