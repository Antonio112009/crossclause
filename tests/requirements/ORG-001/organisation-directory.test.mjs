// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-001 separates identically named projects, saved documents and directory memberships", () =>
  runBrowserFixture("tests/requirements/ORG-001/organisation-directory-browser.mjs"))
