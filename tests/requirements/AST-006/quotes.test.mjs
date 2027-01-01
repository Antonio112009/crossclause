// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-006 local quotes preserve their original ranges and exact retry identity", () =>
  runBrowserFixture("tests/requirements/AST-006/local-quotes.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))

test("AST-006 only the exact approved ranges from a permitted revision reach the provider", () =>
  runBrowserFixture("tests/requirements/AST-006/quotes-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-quote-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))

test("AST-006 independently attach, inspect, pin and remove repeated passages from a model question", () =>
  runBrowserFixture("tests/requirements/AST-006/quotes-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
