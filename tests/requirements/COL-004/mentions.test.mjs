// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-004 and COL-005 mention notifications follow discussion access and share the reply receipt", () =>
  runBrowserFixture("tests/requirements/COL-004/mentions-browser.mjs"))
