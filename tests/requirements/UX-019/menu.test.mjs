// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-019 shows one level of sections for the current role, remembers a hidden menu and opens it on a narrow screen", () =>
  runBrowserFixture("tests/requirements/UX-019/menu-browser.mjs"))
