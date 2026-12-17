// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-017 history previews a safe inverse and explains overlaps and reference conflicts", () =>
  runBrowserFixture("tests/requirements/DOC-017/undo-preview-browser.mjs"))
