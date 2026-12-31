// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-011 proposal previews follow only active incoming links across authorised current agreements", () =>
  runBrowserFixture("tests/requirements/LNK-011/proposal-impact-postgres.mjs"))
