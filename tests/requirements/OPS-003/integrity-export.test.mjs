// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-003 Markdown downloads are attributed to the authorised account and exact named snapshot", async () => {
  await runBrowserFixture("tests/requirements/OPS-003/integrity-export-browser.mjs")
})
