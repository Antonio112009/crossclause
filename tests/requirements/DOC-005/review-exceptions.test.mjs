// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-005 approval freezes accepted review-level risks and blocks action-required findings", () =>
  runBrowserFixture("tests/requirements/DOC-005/review-exceptions-browser.mjs"))
