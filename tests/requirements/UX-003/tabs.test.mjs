// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-003 restores authorised tabs, keeps revisions separate and protects an unsaved draft", () =>
  runBrowserFixture("tests/requirements/UX-003/tabs-browser.mjs"))

test("UX-003 restores a selected clause separately for each authorised account and revision", () =>
  runBrowserFixture("tests/requirements/UX-003/tab-position-browser.mjs"))
