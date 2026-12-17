// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import "../../prototype/draft-merge.test.mjs"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-003 independent changes converge after reconnecting and competing prices require a choice in Chromium", () =>
  runBrowserFixture("tests/requirements/COL-003/co-edit-browser.mjs"))
