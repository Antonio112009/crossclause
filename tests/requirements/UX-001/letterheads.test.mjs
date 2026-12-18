// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-001 letterhead design and version feedback follow the interface language", () =>
  runBrowserFixture("tests/requirements/UX-001/letterheads-browser.mjs"))
