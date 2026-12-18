// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { normaliseCompanyVat } from "../../../src/lib/company-profile.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 owner company profiles retain incomplete and complete versions with scoped access", () =>
  runBrowserFixture("tests/requirements/ORG-007/profile-browser.mjs"))

test("ORG-007 VAT format follows the profile's registration country", () => {
  for (const [country, entered, stored] of [
    ["UK", " ", ""],
    ["GBR", "001 2345 67", "001234567"],
    ["U.K.", "gb 123\u00a04567 89", "GB123456789"],
    ["Northern Ireland", "xi123456789", "XI123456789"],
    ["Великобритания", " gd 012 ", "GD012"],
    ["Scotland", "GB12345", null],
    ["England", "GBGD012", null],
    ["United Kingdom", "DE123456789", null],
    ["Germany", "  DE 123 456 789  ", "DE 123 456 789"],
    ["", "Tax code", "Tax code"],
    ["Germany", "DE\n123", null],
    ["Germany", "X".repeat(81), null],
  ]) assert.equal(normaliseCompanyVat(country, entered), stored, country + ": " + entered)
})
