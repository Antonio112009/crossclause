// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-007 nested references restore both positions and disappear when access ends in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-007/inspector-browser.mjs"))
