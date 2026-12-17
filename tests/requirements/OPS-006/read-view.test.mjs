// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-006 Read preserves the visible selection and opens references on desktop, tablet and phone", () =>
  runBrowserFixture("tests/requirements/OPS-006/read-view-browser.mjs"))
