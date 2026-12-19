// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-001 authorised blank creation and retries preserve a private, versioned drafting brief", () =>
  runBrowserFixture("tests/requirements/DOC-001/drafting-brief-browser.mjs"))
