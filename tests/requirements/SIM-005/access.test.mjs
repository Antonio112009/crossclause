// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-005 historical scenario wording requires a current head and edit access to the same agreement", () =>
  runBrowserFixture("tests/requirements/SIM-005/access-postgres.mjs"))
