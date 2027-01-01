// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 local quote preview counts only included locations and keeps model drafts separate", () =>
  runBrowserFixture("tests/requirements/OPS-008/quote-preview-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-quote-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("../AST-006/transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))

test("OPS-008 local chat previews the actual request and retries a lost reply without following redirects", () =>
  runBrowserFixture("tests/requirements/OPS-008/preview-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
