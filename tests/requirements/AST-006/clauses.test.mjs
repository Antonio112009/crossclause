// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const environment = {
  ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
  CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
}

test("AST-006 and OPS-008 whole clause selections bind order, permissions, revision, retry and cost", () =>
  runBrowserFixture("tests/requirements/AST-006/clauses-postgres.mjs", environment))

test("AST-006 several whole clauses preserve the chosen order, independent pins and explicit scope in both composers", () =>
  runBrowserFixture("tests/requirements/AST-006/clauses-browser.mjs", {
    ...environment,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
