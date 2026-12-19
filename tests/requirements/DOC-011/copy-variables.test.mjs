// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-011 a snapshot copy checks destination access and exposes unconfirmed values in the export controls for the selected content", () =>
  runBrowserFixture("tests/requirements/DOC-011/copy-variables-browser.mjs"))

test("DOC-011 a reviewed copy atomically links selected destination schedules to its first saved revision", () =>
  runBrowserFixture("tests/requirements/DOC-011/copy-schedules-browser.mjs"))
