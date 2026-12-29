// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-016 editors can discover why chat is off without opening a private session", () =>
  runBrowserFixture("tests/requirements/UX-016/chat-availability-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0",
  }))
