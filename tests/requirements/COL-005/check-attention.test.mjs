// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 completed checks with action-required findings appear in the scoped attention inbox", () =>
  runBrowserFixture("tests/requirements/COL-005/check-attention-browser.mjs"))
