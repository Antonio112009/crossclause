// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-002 template coverage follows the pinned clause identity and revision", () =>
  runBrowserFixture("tests/requirements/REV-002/required-outline-browser.mjs"))
