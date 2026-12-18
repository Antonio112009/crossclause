// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-008 combined searches use current ownership, both sharing settings and exact saved revision links", () =>
  runBrowserFixture("tests/requirements/LNK-008/owned-search-browser.mjs"))
