// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-006 identify only affected private tests across linked revisions and reject stale local records", () =>
  runBrowserFixture("tests/requirements/SIM-006/affected-postgres.mjs"))
