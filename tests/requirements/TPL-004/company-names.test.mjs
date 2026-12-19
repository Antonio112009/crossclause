// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 company names and registration details are scoped, explicitly selected and frozen when inserted", () =>
  runBrowserFixture("tests/requirements/TPL-004/company-names-browser.mjs"))
