// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-004 a discussion follows a clause through concurrent editing, undo and revoked access", () =>
  runBrowserFixture("tests/requirements/COL-004/discussion-continuity-browser.mjs"))
