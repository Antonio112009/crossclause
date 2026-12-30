// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-005 reuse selected company and client facts, review corrections and keep independent test copies", () =>
  runBrowserFixture("tests/requirements/ORG-005/memory-browser.mjs"))
