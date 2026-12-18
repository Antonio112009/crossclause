// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 private local conversations preserve exact revisions, session boundaries and retry identity", () =>
  runBrowserFixture("tests/requirements/AST-005/local-conversations-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
