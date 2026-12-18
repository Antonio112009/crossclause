// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-001 withdrawing an exact template version blocks new drafts and preserves prior provenance", () =>
  runBrowserFixture("tests/requirements/TPL-001/template-availability-browser.mjs"))
