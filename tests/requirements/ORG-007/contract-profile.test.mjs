// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 owners select a complete company profile version for a saved contract and restore it from a snapshot", () =>
  runBrowserFixture("tests/requirements/ORG-007/contract-profile-browser.mjs"))
