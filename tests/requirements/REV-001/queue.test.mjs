// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-001 a colleague queues selected checks, sees the saved result and can cancel a waiting run", () =>
  runBrowserFixture("tests/requirements/REV-001/queue-browser.mjs"))

test("REV-001 checks pinned schedule revisions, reports current fields and retries under the original rules", () =>
  runBrowserFixture("tests/requirements/REV-001/schedule-run-browser.mjs"))
