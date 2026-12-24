// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-021 opens projects, contracts and sections from the keyboard within the viewer's access", () =>
  runBrowserFixture("tests/requirements/UX-021/quick-search-browser.mjs"))
