// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-011 tag filters, keyboard moves and drag-and-drop retain project boundaries and revision identities", () =>
  runBrowserFixture("tests/requirements/ORG-011/folders-browser.mjs"))
