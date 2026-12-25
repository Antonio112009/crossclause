// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 one confirmed update reaches every use in one revision and is refused once a colleague removes an affected clause", () =>
  runBrowserFixture("tests/requirements/TPL-004/shared-value-updates-browser.mjs"))
