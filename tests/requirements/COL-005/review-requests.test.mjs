// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 pending reviews notify eligible colleagues and receipts follow project access", () =>
  runBrowserFixture("tests/requirements/COL-005/review-requests-browser.mjs"))
