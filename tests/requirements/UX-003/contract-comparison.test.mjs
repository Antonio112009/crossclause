// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-003 compares fixed saved contracts across authorised projects and rejects a revoked source", () =>
  runBrowserFixture("tests/requirements/UX-003/contract-comparison-browser.mjs"))
