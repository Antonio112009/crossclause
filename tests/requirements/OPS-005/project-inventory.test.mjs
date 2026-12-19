// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 an owner can review project deletion dependencies across archive and restoration", () =>
  runBrowserFixture("tests/requirements/OPS-005/project-inventory-browser.mjs"))
