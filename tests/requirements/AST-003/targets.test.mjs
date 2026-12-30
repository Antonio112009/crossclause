// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-003 local recheck suggestions prioritise private dependencies, restrict client context and recheck access", () =>
  runBrowserFixture("tests/requirements/AST-003/targets-postgres.mjs"))
