// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-004 note reactions are attributed and scoped to the current collaborator and project", () =>
  runBrowserFixture("tests/requirements/COL-004/reactions-browser.mjs"))
