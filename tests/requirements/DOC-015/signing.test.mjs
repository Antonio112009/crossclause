// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-015 external signing stays on the named version and outside copies and client files in Chromium", () =>
  runBrowserFixture("tests/requirements/DOC-015/signing-browser.mjs"))
