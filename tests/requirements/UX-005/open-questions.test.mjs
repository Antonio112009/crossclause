// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-005 Home counts open drafting questions and the workspace list applies isolation and project grants", () =>
  runBrowserFixture("tests/requirements/UX-005/open-questions-browser.mjs"))
