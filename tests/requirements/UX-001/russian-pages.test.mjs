// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-001 every workspace page and the editor use Russian without changing the contract", () =>
  runBrowserFixture("tests/requirements/UX-001/russian-pages-browser.mjs"))
