// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-001 the Workspace language follows the signed-in account without changing saved contract wording", () =>
  runBrowserFixture("tests/requirements/UX-001/interface-language-browser.mjs"))
