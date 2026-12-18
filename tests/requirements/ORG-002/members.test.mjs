// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-002 organisation removal closes active grants and invitations while preserving other access and its audit", () =>
  runBrowserFixture("tests/requirements/ORG-002/members-browser.mjs"))
