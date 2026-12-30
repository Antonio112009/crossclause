// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("SIM-004 approvals, automatic checks, retries and retained results respect company and contract access", () =>
  runBrowserFixture("tests/requirements/SIM-004/access-postgres.mjs"))
