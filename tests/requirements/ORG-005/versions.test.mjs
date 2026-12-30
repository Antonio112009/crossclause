// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-005 dashboard history follows current private profile access and records only committed corrections", () =>
  runBrowserFixture("tests/requirements/ORG-005/versions-postgres.mjs"))
