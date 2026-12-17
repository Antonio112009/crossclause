// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-005 review requests stay on the selected revision and follow current project access", () =>
  runBrowserFixture("tests/requirements/DOC-005/review-request-browser.mjs"))
