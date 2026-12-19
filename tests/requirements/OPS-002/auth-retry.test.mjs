// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 the sign-in form respects the server retry delay and keeps alternate verification available", () =>
  runBrowserFixture("tests/requirements/OPS-002/auth-retry-browser.mjs"))
