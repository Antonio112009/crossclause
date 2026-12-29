// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-019 an editor explains an earlier change and colleagues see recent reasons in the Clause panel", () =>
  runBrowserFixture("tests/requirements/DOC-019/clause-panel-browser.mjs"))
