// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("NEG-003 compare a tracked Word return, separate a later edit, prepare the reply privately and share only the chosen counter", () =>
  runBrowserFixture("tests/requirements/NEG-003/negotiation-browser.mjs", {
    ...process.env, CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-return-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + new URL("./negotiation-fixture.mjs", import.meta.url).href].filter(Boolean).join(" "),
  }))
