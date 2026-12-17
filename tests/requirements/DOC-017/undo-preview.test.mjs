// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-017 history previews and applies a safe inverse with attribution, retry and conflict checks", () =>
  runBrowserFixture("tests/requirements/DOC-017/undo-preview-browser.mjs"))
