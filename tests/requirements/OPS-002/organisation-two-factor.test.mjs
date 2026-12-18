// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 admits password-only trial members and rechecks an organisation's two-factor policy", () =>
  runBrowserFixture("tests/requirements/OPS-002/organisation-two-factor-browser.mjs"))
