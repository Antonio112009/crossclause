// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-006 keyboard reading preserves selection through findings, comparison and reference overlays", () =>
  runBrowserFixture("tests/requirements/OPS-006/read-view-browser.mjs"))
