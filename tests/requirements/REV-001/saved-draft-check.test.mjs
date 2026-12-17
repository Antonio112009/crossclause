// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-001 a quick structural check stays pinned while the editor receives a new revision", () =>
  runBrowserFixture("tests/requirements/REV-001/saved-draft-check-browser.mjs"))
