// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-017 identifies matching contracts by project on touch and keyboard and clears revoked tab labels", () =>
  runBrowserFixture("tests/requirements/UX-017/project-tabs-browser.mjs"))
