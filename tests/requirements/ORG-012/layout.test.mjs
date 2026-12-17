// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-012 switching layout keeps the filtered contracts and the selected folder", () =>
  runBrowserFixture("tests/requirements/ORG-012/layout-browser.mjs"))
