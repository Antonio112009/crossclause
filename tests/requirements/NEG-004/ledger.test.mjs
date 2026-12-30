// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("NEG-004 NEG-005 preserve negotiation rounds, independent terms, versioned limits and current project access", () =>
  runBrowserFixture("tests/requirements/NEG-004/ledger-postgres.mjs", { ...process.env, CROSSCLAUSE_NEGOTIATION: "1" }))
