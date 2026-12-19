// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseProjectTemplateOutline } from "../../../src/lib/project-template-outlines.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-001 reusable drafting defaults accept only transaction type and own-party role", () => {
  const parse = defaults => parseProjectTemplateOutline("Services", "", "Scope", [], [], defaults)
  assert.deepEqual(parse({ ourRole: " Provider ", transactionType: "Maintenance" }).draftingDefaults,
    { ourRole: "Provider", transactionType: "Maintenance" })
  assert.equal(parse({ ourRole: " " }).draftingDefaults, undefined)
  for (const invalid of [{ ourParty: "Client" }, { agreedTerms: "Private amount" },
    { ourRole: "x".repeat(121) }, { transactionType: "x".repeat(161) }, { ourRole: 5 }, { ourRole: "First\nSecond" }, []]) {
    assert.equal(parse(invalid), null)
  }
})

test("TPL-001 pinned drafting defaults stay in the brief, can be cleared and exclude inherited client data", () =>
  runBrowserFixture("tests/requirements/TPL-001/drafting-defaults-browser.mjs"))
