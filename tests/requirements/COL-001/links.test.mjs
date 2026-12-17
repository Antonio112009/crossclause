// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"
import "../../prototype/contract-links.test.mjs"

test("COL-001 internal links preserve the destination, revision and permissions in Chromium", () =>
  runBrowserFixture("tests/requirements/COL-001/links-browser.mjs"))
