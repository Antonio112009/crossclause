// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-009 named versions are opt-in, revision-pinned and filtered by project client under current access", () =>
  runBrowserFixture("tests/requirements/LNK-009/named-version-search-browser.mjs"))
