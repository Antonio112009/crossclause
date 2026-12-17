// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-010 document, table and definition inspector remain navigable at desktop and reflow widths", () =>
  runBrowserFixture("tests/requirements/UX-010/layout-browser.mjs"))
