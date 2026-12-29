// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-011 marks answers absent from the draft and turns a current answer into a private-safe wording proposal", () =>
  runBrowserFixture("tests/requirements/REV-011/answer-proposal-browser.mjs"))
