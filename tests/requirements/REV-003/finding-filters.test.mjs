// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-003 triage opens exact saved drafting markers and exports their evidence independently of filters", () =>
  runBrowserFixture("tests/requirements/REV-003/finding-filters-browser.mjs"))
