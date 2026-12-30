// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-005 private memory follows company and linked client identities with version and access checks", () =>
  runBrowserFixture("tests/requirements/ORG-005/memory-postgres.mjs"))
