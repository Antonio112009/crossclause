// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"
import "../../prototype/starter-templates.test.mjs"

test("TPL-007 catalogue scope, jurisdiction mismatch and independent starter drafts in Chromium", () =>
  runBrowserFixture("tests/requirements/TPL-007/starters-browser.mjs"))
