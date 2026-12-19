// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 keyboard editing crosses clause boundaries and structural changes retain reference identities", () =>
  runBrowserFixture("tests/requirements/DOC-002/continuous-editing-browser.mjs"))
