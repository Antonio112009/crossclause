// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-006 only the owner changes isolation and reads history with one event per decision", () =>
  runBrowserFixture("tests/requirements/ORG-006/isolation-browser.mjs"))
