// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 an owner versions a normalised logo and client copies use only the authorised pinned asset", () =>
  runBrowserFixture("tests/requirements/TPL-008/logo-browser.mjs"))
