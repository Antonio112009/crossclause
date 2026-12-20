// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-019 manual rationale stays attached to saved wording, with corrections and current access", () =>
  runBrowserFixture("tests/requirements/DOC-019/manual-rationale-browser.mjs"))
