// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-001 a blank draft keeps its versioned drafting brief separate from client wording", () =>
  runBrowserFixture("tests/requirements/DOC-001/drafting-brief-browser.mjs"))
