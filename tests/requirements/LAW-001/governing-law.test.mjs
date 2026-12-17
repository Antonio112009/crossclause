// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-001 governing law changes preserve fixed revisions and respect current edit access", () =>
  runBrowserFixture("tests/requirements/LAW-001/governing-law-browser.mjs"))
