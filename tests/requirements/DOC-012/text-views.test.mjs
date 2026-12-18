// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-012 Write, Read and saved preview share rendered content and preserve the editing position", () =>
  runBrowserFixture("tests/requirements/DOC-012/text-views-browser.mjs"))
