// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-020 shows waiting work by role, keeps a failed queue apart from zero and lists contracts in columns", () =>
  runBrowserFixture("tests/requirements/UX-020/overview-browser.mjs"))
