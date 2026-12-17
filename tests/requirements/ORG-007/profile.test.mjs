// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 owner company profiles retain incomplete and complete versions with scoped access", () =>
  runBrowserFixture("tests/requirements/ORG-007/profile-browser.mjs"))
