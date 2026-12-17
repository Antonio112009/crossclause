// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-005 internal reply notifications deduplicate, track read state and disappear on access revocation", () =>
  runBrowserFixture("tests/requirements/COL-005/replies-browser.mjs"))
