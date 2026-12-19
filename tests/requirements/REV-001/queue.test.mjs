// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-001 a colleague queues selected checks, sees progress and the result, and can cancel a waiting run", () =>
  runBrowserFixture("tests/requirements/REV-001/queue-browser.mjs"))

test("REV-001 checks pinned schedules and retries failed runs or schedules under the original rules", () =>
  runBrowserFixture("tests/requirements/REV-001/schedule-run-browser.mjs"))


test("REV-001 cancellation and revocation suppress worker outcomes and missing starter data is reported separately", () =>
  runBrowserFixture("tests/requirements/REV-001/worker-boundaries-browser.mjs"))
