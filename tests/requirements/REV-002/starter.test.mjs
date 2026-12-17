// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-002 finds an omitted starter section and retains renamed sections in both reports", () =>
  runBrowserFixture("tests/requirements/REV-002/starter-browser.mjs"))
