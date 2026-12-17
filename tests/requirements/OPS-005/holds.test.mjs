// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 project holds remain attributable and editable by an owner across archive and restoration", () =>
  runBrowserFixture("tests/requirements/OPS-005/holds-browser.mjs"))
