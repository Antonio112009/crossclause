// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-003 owners archive and restore projects while authorised reads and downloads remain available", () =>
  runBrowserFixture("tests/requirements/ORG-003/archive-browser.mjs"))
