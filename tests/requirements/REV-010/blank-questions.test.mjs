// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-010 an untemplated draft tracks private decisions and adapts guidance to its saved role", () =>
  runBrowserFixture("tests/requirements/REV-010/blank-questions-browser.mjs"))
