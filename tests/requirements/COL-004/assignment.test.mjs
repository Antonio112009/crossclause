// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("COL-004 each eligible assignment is attributed, preserves resolution and sends one internal notification", () =>
  runBrowserFixture("tests/requirements/COL-004/assignment-browser.mjs"))
