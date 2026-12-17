// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"
import "../../prototype/draft-presence.test.mjs"

test("COL-002 named editors, reconnect, visibility, revocation and exports in Chromium", () =>
  runBrowserFixture("tests/requirements/COL-002/presence-browser.mjs"))
