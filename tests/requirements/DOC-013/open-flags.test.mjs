// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-013 open flags link to authorised discussions and respect expiry of scope", () =>
  runBrowserFixture("tests/requirements/DOC-013/open-flags-browser.mjs"))
