// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const env = {
  ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
  CROSSCLAUSE_OPENAI_API_KEY: "synthetic-plan-return-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
}

test("NEG-002 and AST-001 bind a replacement to its plan without authorising a separate negotiation", () =>
  runBrowserFixture("tests/requirements/NEG-002/plan-negotiation-postgres.mjs", env))

test("NEG-002 and AST-001 show one private negotiation alongside structural checks, reopening only its receipt", () =>
  runBrowserFixture("tests/requirements/NEG-002/plan-negotiation-browser.mjs", {
    ...env, NODE_OPTIONS: [env.NODE_OPTIONS, "--import=" + new URL("./plan-negotiation-fixture.mjs", import.meta.url).href]
      .filter(Boolean).join(" "),
  }))
