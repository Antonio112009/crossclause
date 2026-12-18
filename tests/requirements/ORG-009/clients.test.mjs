// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-009 reused clients keep their projects, scoped search and attributed name history", () =>
  runBrowserFixture("tests/requirements/ORG-009/clients-browser.mjs"))
