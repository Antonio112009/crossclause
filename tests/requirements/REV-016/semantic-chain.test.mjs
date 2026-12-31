// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-016 pins semantic dependencies independently of draft edits, history and project grants", () =>
  runBrowserFixture("tests/requirements/REV-016/semantic-chain-postgres.mjs"))
