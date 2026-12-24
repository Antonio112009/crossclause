// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-018 project editors refresh and decide proposals while reviewers read them and closed contracts stay hidden", () =>
  runBrowserFixture("tests/requirements/DOC-018/proposal-team-browser.mjs"))
