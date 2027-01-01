// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 and AST-006 compare the linked schedule revision and reject removed or inaccessible sources", () =>
  runBrowserFixture("tests/requirements/OPS-008/schedules-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
