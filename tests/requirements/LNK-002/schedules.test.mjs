// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-002 schedule paths use exact revisions, stop at cycles and recheck project access", () =>
  runBrowserFixture("tests/requirements/ORG-003/schedules-browser.mjs"))
