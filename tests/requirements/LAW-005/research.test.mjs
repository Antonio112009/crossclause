// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-005 check scope, authorisation, changed evidence, budget settlement, retry and history exclusion", () =>
  runBrowserFixture("tests/requirements/LAW-005/research-policy.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "1", CROSSCLAUSE_LEGAL_RESEARCH: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-research-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))

for (const [fixture, label] of [
  ["research-browser", "LAW-005 private clause research previews dated sources and keeps evidence on reopening and deciding an edit"],
  ["plan-research-browser", "LAW-005 AST-001 look up only the selected topic, bind the clause and reopen citations without repeating the search"],
]) test(label, () =>
  runBrowserFixture("tests/requirements/LAW-005/" + fixture + ".mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_ONLINE_RESEARCH: "1", CROSSCLAUSE_LEGAL_RESEARCH: "1",
    CROSSCLAUSE_CHAT_MODELS: "[]", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-research-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./research-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
