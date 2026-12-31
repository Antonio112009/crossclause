// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 discover a changed fact’s private dependencies and recheck scope across linked agreements", () =>
  runBrowserFixture("tests/requirements/REV-016/impact-sources-postgres.mjs"))
