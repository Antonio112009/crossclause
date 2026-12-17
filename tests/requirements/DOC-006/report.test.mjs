// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-006 Markdown download uses a fixed revision and rechecks access on each request", () =>
  runBrowserFixture("tests/requirements/DOC-006/report-browser.mjs"))
