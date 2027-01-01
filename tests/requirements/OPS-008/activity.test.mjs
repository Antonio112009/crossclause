// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 local chat activity filters before limiting and discards inaccessible results", () =>
  runBrowserFixture("tests/requirements/OPS-008/activity-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))

test("OPS-008 open drafting questions stay inside the authorised scope and link to live decisions", () =>
  runBrowserFixture("tests/requirements/OPS-008/open-questions-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
