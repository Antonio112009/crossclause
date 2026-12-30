// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 stores private run snapshots, hides revoked evidence and purges linked history", () =>
  runBrowserFixture("tests/requirements/REV-016/history-postgres.mjs"))
