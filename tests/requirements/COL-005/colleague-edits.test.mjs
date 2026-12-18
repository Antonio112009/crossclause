// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 grouped colleague edits retain an exact revision, current access and observed read state", () =>
  runBrowserFixture("tests/requirements/COL-005/colleague-edits-browser.mjs"))
