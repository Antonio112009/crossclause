// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 company names, registration details and addresses are scoped and fixed when inserted", () =>
  runBrowserFixture("tests/requirements/TPL-004/company-names-browser.mjs"))
