// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-019 a version comparison opens the reason for the exact saved clause change", () =>
  runBrowserFixture("tests/requirements/DOC-019/comparison-rationale-browser.mjs"))
