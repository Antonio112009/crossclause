// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-018 withdraw and supersede proposals while retaining the original wording, reason and successor", () =>
  runBrowserFixture("tests/requirements/DOC-018/proposal-dispositions-browser.mjs"))
