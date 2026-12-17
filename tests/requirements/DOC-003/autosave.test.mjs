// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-003 a lost save acknowledgement preserves the edit and retries the same revision in Chromium", () =>
  runBrowserFixture("tests/requirements/DOC-003/autosave-browser.mjs"))
