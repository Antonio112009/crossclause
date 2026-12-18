// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-011 wording preview requires confirmation and leaves the saved answer intact", () =>
  runBrowserFixture("tests/requirements/REV-011/answer-wording-browser.mjs"))
