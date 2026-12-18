// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-002 owners remove and restore members without reopening old grants or invitations", () =>
  runBrowserFixture("tests/requirements/ORG-002/members-browser.mjs"))
