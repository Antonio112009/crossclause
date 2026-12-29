// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-003 referrals and dismissals stay filterable while changed review settings leave earlier decisions out", () =>
  runBrowserFixture("tests/requirements/REV-003/finding-referral-browser.mjs"))
