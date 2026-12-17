// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-011 nested folders and moved contracts retain their paths, revision identities and project boundaries", () =>
  runBrowserFixture("tests/requirements/ORG-011/folders-browser.mjs"))
