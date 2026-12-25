// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-003 the application role cannot change or delete any recorded history", () =>
  runBrowserFixture("tests/requirements/OPS-003/append-only-browser.mjs"))
