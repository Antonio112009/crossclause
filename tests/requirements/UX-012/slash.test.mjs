// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-012 inserts from the caret with keyboard and touch, keeps literal slashes and respects read access", () =>
  runBrowserFixture("tests/requirements/UX-012/slash-browser.mjs"))
