// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-004 saved brief values are available only to editors and stay fixed in client copies", () =>
  runBrowserFixture("tests/requirements/TPL-004/party-names-browser.mjs"))
