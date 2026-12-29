// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 bank details are versioned separately and current viewing access follows the active membership", () =>
  runBrowserFixture("tests/requirements/ORG-007/bank-details-browser.mjs"))

test("ORG-007 approved bank details enter the selected saved clause once with separate grants and a client copy", () =>
  runBrowserFixture("tests/requirements/ORG-007/include-bank-details-browser.mjs"))
