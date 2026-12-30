// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-007 chat offers isolated official search links and private bookmarks without contacting a publisher", () =>
  runBrowserFixture("tests/requirements/LAW-007/sources-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "",
  }))
