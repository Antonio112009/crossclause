// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 company names are explicitly selected, access controlled and frozen when inserted", () =>
  runBrowserFixture("tests/requirements/TPL-004/company-names-browser.mjs"))
