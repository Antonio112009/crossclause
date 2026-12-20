// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 an owner can review project dependencies, confirm an exact archive and read deletion history", () =>
  runBrowserFixture("tests/requirements/OPS-005/project-inventory-browser.mjs"))
