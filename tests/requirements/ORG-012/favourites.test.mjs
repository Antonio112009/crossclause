// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-012 personal contract favourites follow the account and remain scoped after moving and revoking access", () =>
  runBrowserFixture("tests/requirements/ORG-012/favourites-browser.mjs"))
