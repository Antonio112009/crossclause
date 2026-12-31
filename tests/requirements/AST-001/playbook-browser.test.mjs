// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-001 reuse a private playbook on a second agreement and pause before the paid step", () =>
  runBrowserFixture("tests/requirements/AST-001/playbook-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-plan-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./review-plan-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
