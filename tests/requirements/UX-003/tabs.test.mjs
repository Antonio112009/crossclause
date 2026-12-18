// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-003 restores authorised tabs and their limits, resumes the last revision and protects unsaved work", () =>
  runBrowserFixture("tests/requirements/UX-003/tabs-browser.mjs"))

test("UX-003 restores reading position and inspector preferences separately for each authorised account", () =>
  runBrowserFixture("tests/requirements/UX-003/tab-position-browser.mjs"))
