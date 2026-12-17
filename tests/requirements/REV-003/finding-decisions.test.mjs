// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-003 review decisions preserve their reasons, saved revision, concurrency and access", () =>
  runBrowserFixture("tests/requirements/REV-003/finding-decisions-browser.mjs"))
