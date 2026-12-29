// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 local chat previews the actual request and retries a lost reply without following redirects", () =>
  runBrowserFixture("tests/requirements/OPS-008/preview-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
