// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-011 answers and deferred questions survive reloads and stay outside the client draft in Chromium", () =>
  runBrowserFixture("tests/requirements/REV-011/decisions-browser.mjs"))
