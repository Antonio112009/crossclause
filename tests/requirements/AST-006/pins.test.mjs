// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

function withTwoProviders(fixture) {
  return runBrowserFixture("tests/requirements/AST-006/" + fixture, {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_KEY_FIXTURE: "synthetic-alternative",
    CROSSCLAUSE_CHAT_MODELS: JSON.stringify([{
      provider: "Test server", model: "review", reasoning: false, endpoint: "https://example.test/v1/chat/completions",
      keyRef: "CROSSCLAUSE_CHAT_KEY_FIXTURE", inputCents: 100, outputCents: 200, retentionDays: 3,
    }]),
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  })
}

test("AST-006 a saved clause pin survives follow-ups but never supplies an omitted question, another chat or a different destination", () =>
  withTwoProviders("pins-browser.mjs"))

test("AST-006 refresh a set of quotes together after renumbering or replacing words", () =>
  withTwoProviders("quote-refresh-browser.mjs"))

test("AST-006 and OPS-008 require a new source decision after denial or a withheld reply", () =>
  withTwoProviders("revoked-browser.mjs"))
