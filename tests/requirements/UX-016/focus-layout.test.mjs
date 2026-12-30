// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-016 Contract and chat preserves the selection, unsent message and separate desktop widths", () =>
  runBrowserFixture("tests/requirements/UX-016/focus-layout-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "",
  }))
