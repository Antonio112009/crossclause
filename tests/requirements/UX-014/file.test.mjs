// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-014 File names a confirmed revision and restricts contract details and exports to the current role", () =>
  runBrowserFixture("tests/requirements/UX-014/file-browser.mjs"))
