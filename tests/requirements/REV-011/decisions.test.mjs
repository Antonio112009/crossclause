// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-011 private decisions stay outside the client copy and pending approvals show questions from the exact snapshot", () =>
  runBrowserFixture("tests/requirements/REV-011/decisions-browser.mjs"))

test("REV-011 private decision history keeps earlier answers visible across revisions, pagination and archive", () =>
  runBrowserFixture("tests/requirements/REV-011/decision-history-browser.mjs"))
