// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 project client names are scoped to editable contracts and inserted as fixed values", async () => {
  await runBrowserFixture("tests/requirements/TPL-004/project-client-names-browser.mjs")
})
