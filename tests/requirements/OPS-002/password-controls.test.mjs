// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { accountPassword } from "../../../src/lib/account-password.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-002 enforces each password rule when creating a credential", () => {
  assert.equal(accountPassword("A1!bcdefgh"), true)
  assert.equal(accountPassword("Б3!вгдежзи"), true)
  for (const invalid of ["A1!bcdefg", "a1!bcdefgh", "A1!BCDEFGH", "Ab!cdefghi", "A1bcdefghi", "A1!\ncdefgh", "A1!" + "b".repeat(126)]) {
    assert.equal(accountPassword(invalid), false)
  }
  assert.equal(accountPassword(null), false)
})

test("OPS-002 masks passwords, checks a new credential and cancels second-factor setup", () =>
  runBrowserFixture("tests/requirements/OPS-002/password-controls-browser.mjs"))
