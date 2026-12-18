// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 generated contents use the selected layout and the exact revision's clause targets", () =>
  runBrowserFixture("tests/requirements/TPL-008/contents-browser.mjs"))
