// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-003 a failed save repeats itself and unsaved text survives an ended session in Chromium", () =>
  runBrowserFixture("tests/requirements/DOC-003/session-recovery-browser.mjs"))
