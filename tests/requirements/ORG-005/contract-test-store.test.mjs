// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-005 contract test facts stay private across concurrent changes, revocation and deletion", () =>
  runBrowserFixture("tests/requirements/ORG-005/contract-test-store-postgres.mjs"))
