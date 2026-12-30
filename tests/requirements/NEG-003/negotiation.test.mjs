// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("NEG-003 protect sent and current revisions, meter exact submissions, stage a reviewed offer once and enforce revocation", () =>
  runBrowserFixture("tests/requirements/NEG-003/negotiation-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1", CROSSCLAUSE_NEGOTIATION: "1", CROSSCLAUSE_CHAT_MODELS: "[]",
    CROSSCLAUSE_OPENAI_API_KEY: "synthetic-negotiation-key", CROSSCLAUSE_OPENAI_PENCE_PER_USD: "100",
  }))
