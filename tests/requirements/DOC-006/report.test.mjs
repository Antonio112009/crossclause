// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-006 Markdown and Word downloads use a fixed revision and recheck access on each request", () =>
  runBrowserFixture("tests/requirements/DOC-006/report-browser.mjs"))
