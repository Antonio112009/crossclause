// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 follows a cyclic cross-project chain at pinned and current revisions and rechecks every grant", () =>
  runBrowserFixture("tests/requirements/REV-016/chain-postgres.mjs"))
