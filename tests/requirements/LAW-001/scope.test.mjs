// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-001 review scope retains the saved choice and asks for missing dates before legal review", () =>
  runBrowserFixture("tests/requirements/LAW-001/scope-browser.mjs"))
