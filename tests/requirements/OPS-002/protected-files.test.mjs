// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 a protected Word file requires a confirmed, unexpired session and cross-site changes leave no contract text in diagnostics", () =>
  runBrowserFixture("tests/requirements/OPS-002/protected-files-browser.mjs"))
