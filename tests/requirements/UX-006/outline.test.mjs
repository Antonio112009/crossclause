// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-006 keyboard traversal preserves the position until activation and reaches the last clause", () =>
  runBrowserFixture("tests/requirements/UX-006/outline-browser.mjs"))
