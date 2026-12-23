// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-004 Back checks access again on every kind of workspace page and keeps unsaved text in Chromium", { timeout: 120_000 }, () =>
  runBrowserFixture("tests/requirements/ORG-004/history-browser.mjs"))
