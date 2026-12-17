// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-012 shared project pins survive moves and appear once alongside personal favourites", () =>
  runBrowserFixture("tests/requirements/ORG-012/pins-browser.mjs"))
