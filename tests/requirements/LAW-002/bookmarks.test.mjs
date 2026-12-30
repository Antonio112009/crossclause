// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-002 legal bookmarks stay private, bounded and local through revocation and project deletion", () =>
  runBrowserFixture("tests/requirements/LAW-002/bookmarks-postgres.mjs", { ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1" }))
