// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-019 the private rationale report exports exact snapshot wording and audits only eligible downloads", () =>
  runBrowserFixture("tests/requirements/DOC-019/rationale-report-browser.mjs"))
