// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readCompanyProfile } from "../../../src/server/company-profile.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: new URL(owner.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  await owner.getByRole("link", { name: "Company profile", exact: true }).click()
  await owner.getByRole("heading", { name: "Company profile", exact: true }).waitFor()
  const lookup = owner.getByRole("region", { name: "Look up Companies House", exact: true })
  const legalName = owner.getByLabel("Legal name", { exact: true })
  const address = owner.getByLabel("Registered address", { exact: true })
  await owner.getByLabel("Trading name", { exact: true }).fill("Trading fixture")
  await owner.getByLabel("Tax identifier or VAT number", { exact: true }).fill("Manual tax fixture")
  await owner.getByLabel("Country of registration", { exact: true }).fill("United Kingdom")
  const terms = "Keep the agreed terms from the private fixture."
  await owner.getByLabel("Standard payment terms", { exact: true }).fill(terms)

  const number = lookup.getByLabel("Public company registration number", { exact: true })
  const search = lookup.getByRole("button", { name: "Look up company", exact: true })
  await number.fill("sc123456")
  await search.click()
  await lookup.getByText("Synthetic Registry Studio Limited", { exact: true }).waitFor()
  await lookup.getByText("active", { exact: true }).waitFor()
  assert.equal(await legalName.inputValue(), "")
  assert.equal(await address.inputValue(), "")
  assert.equal(await readCompanyProfile(pool, scope), null)
  const apply = lookup.getByRole("button", { name: "Use these details", exact: true })
  await apply.click()
  assert.equal(await legalName.inputValue(), "Synthetic Registry Studio Limited")
  assert.equal(await address.inputValue(), "12 Sample Street\nEdinburgh\nEH1 1AA\nScotland")
  assert.equal(await owner.getByLabel("Company registration number", { exact: true }).inputValue(), "SC123456")
  assert.equal(await readCompanyProfile(pool, scope), null)
  await owner.getByRole("button", { name: "Save company profile", exact: true }).click()
  await owner.getByRole("status").filter({ hasText: /Version 1 · Complete/ }).waitFor()
  const saved = await readCompanyProfile(pool, scope)
  assert.equal(saved.legalName, "Synthetic Registry Studio Limited")
  assert.equal(saved.tradingName, "Trading fixture")
  assert.equal(saved.taxIdentifier, "Manual tax fixture")
  assert.equal(saved.registrationCountry, "United Kingdom")
  assert.equal(saved.paymentTerms, terms)

  await number.fill("SC123457")
  await search.click()
  await lookup.getByText("Synthetic Studio Without Address", { exact: true }).waitFor()
  await apply.click()
  assert.equal(await address.inputValue(), saved.registeredAddress)
  assert.deepEqual(await readCompanyProfile(pool, scope), saved)

  await number.fill("SC999999")
  await search.click()
  await lookup.getByRole("alert").getByText("Companies House did not find that number.", { exact: true }).waitFor()
  assert.equal(await apply.count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
