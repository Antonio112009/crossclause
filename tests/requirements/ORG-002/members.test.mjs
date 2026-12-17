// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-002 the owner directory distinguishes active membership from access to individual projects", () =>
  runBrowserFixture("tests/requirements/ORG-002/members-browser.mjs"))
