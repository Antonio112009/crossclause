// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-011 reopens a dependent decision when the inspection period changes and preserves snapshot scope", () =>
  runBrowserFixture("tests/requirements/REV-011/payment-period-change-browser.mjs"))
