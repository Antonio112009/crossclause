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
  const tax = owner.getByLabel("Other tax identifier", { exact: true })
  const vat = owner.getByLabel("VAT registration number", { exact: true })
  await tax.fill("Manual tax fixture")
  await vat.fill("GB 123 4567 89")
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
  assert.equal(await tax.inputValue(), "Manual tax fixture")
  assert.equal(await vat.inputValue(), "GB 123 4567 89")
  assert.equal(await owner.getByLabel("Company registration number", { exact: true }).inputValue(), "SC123456")
  assert.equal(await readCompanyProfile(pool, scope), null)
  await owner.getByRole("button", { name: "Save company profile", exact: true }).click()
  await owner.getByRole("status").filter({ hasText: /Version 1 · Complete/ }).waitFor()
  const saved = await readCompanyProfile(pool, scope)
  assert.equal(saved.legalName, "Synthetic Registry Studio Limited")
  assert.equal(saved.tradingName, "Trading fixture")
  assert.equal(saved.taxIdentifier, "Manual tax fixture")
  assert.equal(saved.vatNumber, "GB123456789")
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

  const profile = owner.url()
  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(profile)
  const russianLookup = owner.getByRole("region", { name: "Поиск в реестре Companies House", exact: true })
  const russianNumber = russianLookup.getByLabel("Публичный регистрационный номер компании", { exact: true })
  const russianSearch = russianLookup.getByRole("button", { name: "Найти компанию", exact: true })
  await russianNumber.fill("SC999999")
  await russianSearch.click()
  await russianLookup.getByRole("alert").getByText("В реестре Companies House нет компании с таким номером.", { exact: true }).waitFor()
  await russianNumber.fill("SC123456")
  await russianSearch.click()
  await russianLookup.getByText("Юридическое наименование", { exact: true }).waitFor()
  await russianLookup.getByText(saved.legalName, { exact: true }).waitFor()
  await russianLookup.getByText("Статус в реестре Companies House", { exact: true }).waitFor()
  await russianLookup.getByText("active", { exact: true }).waitFor()
  assert.equal(await russianLookup.locator("dd").filter({ hasText: "12 Sample Street" }).innerText(), saved.registeredAddress)
  await russianLookup.getByRole("button", { name: "Подставить реквизиты", exact: true }).click()
  await russianLookup.getByRole("status").getByText(/Реквизиты добавлены в форму/).waitFor()
  assert.deepEqual(await readCompanyProfile(pool, scope), saved)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
