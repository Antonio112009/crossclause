// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readCompanyProfile, saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { createOrganisation, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const save = page => page.getByRole("button", { name: "Save company profile", exact: true })

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId }
  await owner.getByRole("link", { name: "Company profile", exact: true }).click()
  const profile = organisation + "/profile"
  await owner.waitForURL(profile)
  await owner.getByLabel("Legal name", { exact: true }).fill("Synthetic Engineering Ltd")
  await owner.getByLabel("Trading name", { exact: true }).fill("Synthetic Studio")
  await owner.getByLabel("Country of registration", { exact: true }).fill("United Kingdom")
  await owner.getByLabel("Company registration number", { exact: true }).fill("EXAMPLE-001")
  const otherTax = owner.getByLabel("Other tax identifier", { exact: true })
  const vat = owner.getByLabel("VAT registration number", { exact: true })
  const otherTaxIdentifier = "Synthetic legacy tax record"
  await otherTax.fill(otherTaxIdentifier)
  await owner.getByText("Optional. Use nine digits", { exact: false }).waitFor()
  await save(owner).click()
  await owner.getByRole("status").filter({ hasText: /Version 1 · Draft/ }).waitFor()
  const original = await readCompanyProfile(pool, scope, 1)
  assert.equal(original.legalName, "Synthetic Engineering Ltd")
  assert.equal(original.registeredAddress, "")
  assert.equal(original.paymentTerms, "")
  assert.equal(original.taxIdentifier, otherTaxIdentifier)
  assert.equal(original.vatNumber, "")
  assert.equal(original.createdBy, actorId)

  const stale = await ownerContext.newPage()
  stale.setDefaultTimeout(7500)
  await stale.goto(profile)
  await stale.getByLabel("Legal name", { exact: true }).fill("Stale name")
  const address = "1 Fixture Way\nTest Borough"
  await owner.getByLabel("Registered address", { exact: true }).fill(address)
  const terms = "Payment is due after receipt of the invoice.\nNotify the accounts team of invoice queries."
  const termsField = owner.getByLabel("Standard payment terms", { exact: true })
  await termsField.fill(terms)
  await vat.fill("GB123")
  await save(owner).click()
  await owner.getByRole("alert").filter({ hasText: /Check the VAT registration number/ }).waitFor()
  assert.equal((await readCompanyProfile(pool, scope)).version, 1)
  assert.equal(await vat.inputValue(), "GB123")
  assert.equal(await otherTax.inputValue(), otherTaxIdentifier)
  assert.equal(await termsField.inputValue(), terms)
  await vat.fill("gb 123 4567 89")
  await save(owner).click()
  await owner.getByRole("status").filter({ hasText: /Version 2 · Complete/ }).waitFor()
  await save(stale).click()
  await stale.getByRole("alert").filter({ hasText: /A newer profile was saved/ }).waitFor()
  assert.equal((await readCompanyProfile(pool, scope)).registeredAddress, address)
  assert.equal((await readCompanyProfile(pool, scope)).taxIdentifier, otherTaxIdentifier)
  assert.equal((await readCompanyProfile(pool, scope)).vatNumber, "GB123456789")
  assert.equal((await readCompanyProfile(pool, scope)).paymentTerms, terms)
  await owner.getByRole("link", { name: "Previous version" }).click()
  await owner.waitForURL(profile + "?version=1")
  await owner.getByText("Synthetic Engineering Ltd", { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /Version 1 · Draft/ }).waitFor()
  assert.equal(await save(owner).count(), 0)
  await owner.getByText(otherTaxIdentifier, { exact: true }).waitFor()
  assert.equal(await owner.getByText("GB123456789", { exact: true }).count(), 0)
  assert.equal(await owner.getByText("Stale name", { exact: true }).count(), 0)
  assert.equal(await owner.getByText("Notify the accounts team", { exact: false }).count(), 0)

  const other = await createOrganisation(pool, { ...scope, organisationId: randomUUID() }, "Other fixture entity")
  assert(other)
  assert.equal(await readCompanyProfile(pool, { ...scope, organisationId: other.id }), null)
  assert.equal((await withOrganisationRead(pool, { ...scope, organisationId: other.id }, client =>
    client.query("SELECT vat_number FROM crossclause.company_profile_version WHERE organisation_id = $1", [scope.organisationId]))).rowCount, 0)
  assert.equal((await pool.query("SELECT FROM crossclause.company_profile_version")).rowCount, 0)
  await assert.rejects(pool.query("DELETE FROM crossclause.company_profile_version"), { code: "42501" })

  const projectId = randomUUID()
  assert(await createProject(pool, scope, projectId, "Profile fixture project"))
  await owner.goto(organisation + "/projects/" + projectId + "/people")
  const observer = { email: "reader@example.test", name: "Profile Reader", role: "reader", password }
  await registerColleague(owner, reader, observer)
  await enrolFirstSession(reader, { origin, ...observer })
  const [colleague] = await listProjectAccess(pool, { ...scope, projectId })
  const readerScope = { ...scope, actorId: colleague.id }
  assert.equal(await readCompanyProfile(pool, readerScope), null)
  assert.equal(await saveCompanyProfile(pool, readerScope, { base: 2, requestId: randomUUID(), details: original }), "unavailable")
  assert.equal(await saveCompanyProfile(pool, readerScope, {
    base: 2, requestId: randomUUID(), details: { ...original, vatNumber: "Invalid" },
  }), "unavailable")
  assert.equal((await reader.request.get(profile + "?version=1")).status(), 404)

  const latest = await readCompanyProfile(pool, scope)
  const attempt = { base: 2, requestId: randomUUID(), details: { ...latest, tradingName: "Synthetic Design" } }
  const concurrent = { base: 2, requestId: randomUUID(), details: { ...latest, tradingName: "Synthetic Research" } }
  const results = await Promise.all([saveCompanyProfile(pool, scope, attempt), saveCompanyProfile(pool, scope, concurrent)])
  assert.deepEqual([...results].sort(), ["conflict", "saved"])
  const accepted = results[0] === "saved" ? attempt : concurrent
  assert.equal(await saveCompanyProfile(pool, scope, { ...accepted,
    details: { ...accepted.details, vatNumber: "gb 123 4567 89" },
  }), "saved")
  assert.equal(await saveCompanyProfile(pool, scope, { ...accepted,
    details: { ...accepted.details, vatNumber: "GB987654321" },
  }), "conflict")
  assert.equal(await saveCompanyProfile(pool, scope, { ...accepted,
    details: { ...accepted.details, paymentTerms: "Different synthetic terms" },
  }), "conflict")
  assert.equal((await readCompanyProfile(pool, scope)).version, 3)
  await owner.goto(profile)
  assert.equal(await termsField.inputValue(), terms)
  assert.equal(await vat.inputValue(), "GB123456789")
  await termsField.fill("")
  await vat.fill("")
  await save(owner).click()
  await owner.getByRole("status").filter({ hasText: /Version 4 · Complete/ }).waitFor()
  assert.equal((await readCompanyProfile(pool, scope)).paymentTerms, "")
  assert.equal((await readCompanyProfile(pool, scope)).vatNumber, "")
  await owner.getByRole("link", { name: "Previous version" }).click()
  await owner.getByText("Notify the accounts team", { exact: false }).waitFor()
  await owner.getByText("GB123456789", { exact: true }).waitFor()
  assert.equal((await readCompanyProfile(pool, scope, 3)).paymentTerms, terms)
  assert.equal((await readCompanyProfile(pool, scope, 3)).vatNumber, "GB123456789")
  const englishTime = owner.getByRole("status").locator("time")
  const previousInstant = await englishTime.getAttribute("datetime")
  const englishDate = await englishTime.innerText()

  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(profile)
  await owner.getByRole("heading", { name: "Профиль компании", exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /Версия 4 · Заполнен/ }).waitFor()
  assert.equal(await owner.locator(".identity-shell").getAttribute("lang"), "ru")
  await owner.getByRole("button", { name: "Выйти", exact: true }).waitFor()
  await owner.getByRole("link", { name: "Предыдущая версия", exact: true }).click()
  await owner.waitForURL(profile + "?version=3")
  await owner.getByRole("status").filter({ hasText: /Версия 3 · Заполнен/ }).waitFor()
  const russianTime = owner.getByRole("status").locator("time")
  assert.equal(await russianTime.getAttribute("datetime"), previousInstant)
  const russianDate = await russianTime.innerText()
  assert.notEqual(russianDate, englishDate)
  assert.match(russianDate, /\p{Script=Cyrillic}.*UTC/u)
  await owner.getByText("Юридический адрес", { exact: true }).waitFor()
  await owner.getByText(address, { exact: false }).waitFor()
  await owner.getByText("GB123456789", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "Текущий профиль", exact: true }).click()

  const russianSave = owner.getByRole("button", { name: "Сохранить профиль компании", exact: true })
  const russianVat = owner.getByLabel("Регистрационный номер НДС", { exact: true })
  const latestInRussian = await readCompanyProfile(pool, scope)
  assert.equal(latestInRussian.version, 4)
  assert.equal(await owner.getByLabel("Юридическое наименование", { exact: true }).inputValue(), latestInRussian.legalName)
  await russianVat.fill("GB123")
  await russianSave.click()
  await owner.getByRole("alert").filter({ hasText: /Проверьте номер НДС/ }).waitFor()
  assert.equal((await readCompanyProfile(pool, scope)).version, 4)
  assert.equal(await russianVat.inputValue(), "GB123")
  await stale.goto(profile)
  await stale.getByLabel("Юридическое наименование", { exact: true }).fill("Another stale name")
  await owner.getByLabel("Страна регистрации", { exact: true }).fill("Germany")
  await owner.getByText("Укажите номер НДС, выданный в стране регистрации.", { exact: false }).waitFor()
  await russianVat.fill("  DE 123 456 789  ")
  await russianSave.click()
  await owner.getByRole("status").filter({ hasText: /Версия 5 · Заполнен/ }).waitFor()
  await stale.getByRole("button", { name: "Сохранить профиль компании", exact: true }).click()
  await stale.getByRole("alert").getByText(/Профиль уже обновлён/).waitFor()
  const savedInRussian = await readCompanyProfile(pool, scope)
  assert.equal(savedInRussian.version, 5)
  assert.equal(savedInRussian.vatNumber, "DE 123 456 789")
  assert.equal(savedInRussian.legalName, latestInRussian.legalName)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
