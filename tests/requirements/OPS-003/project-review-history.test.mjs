// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-003 project owners can trace submitted snapshots and decisions across review history pages", async () => {
  await runBrowserFixture("tests/requirements/OPS-003/project-review-history-browser.mjs")
})
