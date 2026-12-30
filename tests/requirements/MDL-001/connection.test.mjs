// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("MDL-001 owners grant, check and revoke OpenAI access and editors must preview the exact data before a single send", () =>
  runBrowserFixture("tests/requirements/MDL-001/connection-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_OPENAI_API_KEY: "synthetic-model-key",
    CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./openai-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
