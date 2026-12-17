// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-009 independent clients can be reused in projects while search and links respect grants", () =>
  runBrowserFixture("tests/requirements/ORG-009/clients-browser.mjs"))
