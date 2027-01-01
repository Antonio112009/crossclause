// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

function runPicker(fixture) {
  return runBrowserFixture("tests/requirements/AST-006/" + fixture, {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100", CROSSCLAUSE_CHAT_MODELS: "[]",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./transport.mjs", import.meta.url).href].filter(Boolean).join(" "),
  })
}

test("AST-006 + and @ inspect saved sources and add only the confirmed reference", () => runPicker("picker-browser.mjs"))

test("AST-006 and OPS-008 use the selected revision for removed clauses and repeated paragraphs", () =>
  runPicker("revision-picker-browser.mjs"))
