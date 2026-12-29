// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-019 accepted proposals, declined advice and long histories stay in order and out of client documents", () =>
  runBrowserFixture("tests/requirements/DOC-019/rationale-history-browser.mjs"))
