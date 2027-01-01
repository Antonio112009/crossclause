// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 local clause search preserves exact citations and excludes unauthorised projects", () =>
  runBrowserFixture("tests/requirements/OPS-008/wording-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
