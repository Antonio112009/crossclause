// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-004 monitor a playbook, repair selected terms in one revision and approve one exact recheck", () =>
  runBrowserFixture("tests/requirements/AST-004/enforcement-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "0", CROSSCLAUSE_LEGAL_RESEARCH: "0",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-enforcement-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./enforcement-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
