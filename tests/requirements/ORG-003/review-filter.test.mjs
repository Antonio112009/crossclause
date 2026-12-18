// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-003 project review filters use the current saved revision and the viewer's grants", () =>
  runBrowserFixture("tests/requirements/ORG-003/review-filter-browser.mjs"))
