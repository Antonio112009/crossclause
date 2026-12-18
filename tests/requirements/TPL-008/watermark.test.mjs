// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 a saved watermark stays with its layout in the sample, print and Word", () =>
  runBrowserFixture("tests/requirements/TPL-008/watermark-browser.mjs"))
