// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 bank details stay out of local conversations and password sessions, and leave saved versions unchanged", () =>
  runBrowserFixture("tests/requirements/ORG-007/bank-details-limits-browser.mjs", { ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1" }))
