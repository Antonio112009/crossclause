// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-010 required template inputs guide drafting and stay private in saved reviews", () =>
  runBrowserFixture("tests/requirements/REV-010/template-questions-browser.mjs"))
