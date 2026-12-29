// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Quick review project"))
  assert(await createContract(pool, scope, "Synthetic review agreement"))
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.content[0].content.push({ type: "reference", attrs: { target: "clause-" + randomUUID() } })
  draft.clauses.termination.content = [{ type: "paragraph" }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const check = inspector.getByRole("region", { name: "Integrity check", exact: true })
  await openPanelTab(page, "Checks")
  await button(check, "Check saved revision").click()
  await check.getByRole("status").getByText("Revision 2 · Rules version 4", { exact: true }).waitFor()
  await check.getByText("1 unresolved internal reference", { exact: true }).waitFor()
  await check.getByText("Empty clause", { exact: true }).waitFor()
  const oldLink = check.getByRole("link", { name: "Open 2. Scope of services in revision 2", exact: true })
  assert.equal(await oldLink.getAttribute("href"), new URL(contract).pathname + "?revision=2&clause=services")
  assert.equal((await readContract(pool, scope)).revision, 2)

  const canvas = page.getByTestId("canvas")
  await canvas.locator('button[data-reference="business-day"]').click()
  await inspector.getByRole("heading", { name: "Business Day", exact: true }).waitFor()
  assert.equal(await check.isVisible(), false)
  await button(inspector, "Close inspector").click()
  await oldLink.waitFor()

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: readDraft(null) })).status, "saved")
  await check.getByText("Revision 3 is available to check.", { exact: true }).waitFor()
  await oldLink.waitFor()
  await button(check, "Run check again").click()
  await check.getByRole("status").getByText("Revision 3 · Rules version 4", { exact: true }).waitFor()
  await check.getByText("No structural findings in the checked clauses.", { exact: true }).waitFor()
  assert.equal(await oldLink.count(), 0)
  await button(check, "Clear results").click()
  assert(await button(check, "Check saved revision").evaluate(element => element === document.activeElement))
  await page.goto(contract + "?revision=2")
  await canvas.getByRole("heading", { name: /Scope of services/ }).waitFor()
  assert.equal(await button(check, "Check saved revision").count(), 0)

  draft.clauses.services.content[0].content.push({ type: "reference", attrs: { target: "clause-" + randomUUID() } })
  draft.clauses.payment.content[0].content.push({ type: "text", text: " [[Price]]" })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft })).status, "saved")
  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(contract)
  const localised = page.getByRole("region", { name: "Проверка структуры", exact: true })
  await openPanelTab(page, "Проверки")
  await button(localised, "Проверить сохранённую редакцию").press("Enter")
  await localised.getByRole("status").getByText("Редакция 4 · Версия правил 4", { exact: true }).waitFor()
  await localised.getByText("2 нерабочие ссылки", { exact: true }).waitFor()
  await localised.getByText("Пустой пункт", { exact: true }).waitFor()
  const marker = localised.getByRole("listitem").filter({ hasText: "Незаполненное поле" })
  await marker.getByText("Price", { exact: true }).waitFor()
  const translatedLink = localised.getByRole("link", { name: "Открыть «2. Scope of services» в редакции 4", exact: true })
  await translatedLink.waitFor()
  assert.equal(await translatedLink.getAttribute("href"), new URL(contract).pathname + "?revision=4&clause=services")
  await localised.getByText("Область проверки", { exact: true }).click()
  await localised.getByText("Выберите применимое право и подтвердите планируемую дату подписания и дату оценки для правовой оценки.", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 4)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
