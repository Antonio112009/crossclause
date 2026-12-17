// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-002 an editor pins a letterhead version across previews, Word and snapshot history", () =>
  runBrowserFixture("tests/requirements/TPL-002/pinned-letterhead-browser.mjs"))
