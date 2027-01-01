// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 and AST-006 inspect only active company rules and exact saved outcomes in the local picker", () =>
  runBrowserFixture("tests/requirements/OPS-008/rules-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
