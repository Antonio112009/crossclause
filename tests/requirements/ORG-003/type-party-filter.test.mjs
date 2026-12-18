// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-003 filters by recorded type and party without disclosing restricted drafting briefs", () =>
  runBrowserFixture("tests/requirements/ORG-003/type-party-filter-browser.mjs"))
