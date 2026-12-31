// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-004 every workspace address and table hides records from outsiders and revoked colleagues", { timeout: 120_000 }, () =>
  runBrowserFixture("tests/requirements/ORG-004/boundaries-browser.mjs", { ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_DEAL_CONSISTENCY: "1" }))
