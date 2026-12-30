// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-009 agent edits show a private on-sheet diff and only confirmed individual acceptances change the draft", () =>
  runBrowserFixture("tests/requirements/UX-009/agent-preview-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-agent-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./agent-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
