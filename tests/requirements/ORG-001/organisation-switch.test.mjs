// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-001 switching companies keeps a failed edit in place and leaves only after its save is confirmed", () =>
  runBrowserFixture("tests/requirements/ORG-001/organisation-switch-browser.mjs"))
