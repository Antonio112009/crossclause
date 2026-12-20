// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 bank details are versioned separately and current viewing access follows the active membership", () =>
  runBrowserFixture("tests/requirements/ORG-007/bank-details-browser.mjs"))
