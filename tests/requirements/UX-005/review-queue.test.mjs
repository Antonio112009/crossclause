// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-005 Home counts each pending agreement once and distinguishes missing workload data", () =>
  runBrowserFixture("tests/requirements/UX-005/review-queue-browser.mjs"))
