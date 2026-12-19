// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 owners confirm exact discussion deletion requests and stale reviews cannot create records", () =>
  runBrowserFixture("tests/requirements/OPS-005/discussion-deletion-request-browser.mjs"))
