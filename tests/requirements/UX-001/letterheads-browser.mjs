// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract } from "../../../src/server/contracts.ts"
import { listLetterheadVersions, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const content = "Fictional Letterhead"
const heading = "Services & delivery"

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await page.goto(origin + "/workspace")
  await page.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(page, "Apply language").click()
  await page.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await page.goto(workspace + "/letterheads")
  await page.getByRole("heading", { name: "Фирменные бланки", exact: true }).waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "ru")
  const field = page.getByLabel("Название бланка", { exact: true })
  const margin = page.getByLabel("Поля (мм)", { exact: true })
  assert.equal(await page.getByLabel("Размер основного текста (пт)", { exact: true }).inputValue(), "11.5")
  const sample = page.frameLocator('iframe[title="Образец оформления договора"]')
  await field.fill(content)
  await page.getByLabel("Шрифт", { exact: true }).selectOption({ label: "Без засечек" })
  await page.getByLabel("Строка над заголовком первой страницы", { exact: true }).fill(heading)
  await page.getByRole("checkbox", { name: "Добавить оглавление", exact: true }).check()
  await sample.getByRole("navigation", { name: "Contents", exact: true }).waitFor()
  await sample.getByText(heading, { exact: true }).waitFor()
  await margin.fill("14")
  await page.getByRole("status").getByText(/Укажите поля от 15 до 35 мм/).waitFor()
  assert(await button(page, "Создать бланк").isDisabled())
  await button(page, "Отменить последнее изменение").click()
  assert.equal(await margin.inputValue(), "22")
  await button(page, "Создать бланк").click()
  await page.getByText(content + " · Версия 1", { exact: true }).waitFor()
  const letterhead = new URL(page.url()).searchParams.get("letterhead")
  assert(letterhead)
  const history = page.getByRole("region", { name: "История версий", exact: true })
  assert.match(await history.locator("time").innerText(), / UTC$/)
  const [version] = await listLetterheadVersions(pool, scope, letterhead)
  assert.equal(version.heading, heading)
  assert.equal(version.contents, true)
  assert.equal(await saveLetterhead(pool, scope, { id: letterhead, base: 1, requestId: randomUUID(),
    details: { ...version, footer: "A colleague's footer" } }), "saved")
  await margin.fill("24")
  await button(page, "Сохранить новую версию").click()
  await page.getByRole("alert").getByText(/Возможно, появилась новая версия/).waitFor()
  assert.equal(await margin.inputValue(), "24")
  await page.reload()
  await page.getByText(content + " · Версия 2", { exact: true }).waitFor()
  await page.getByRole("link", { name: "Версия 1", exact: true }).click()
  await page.getByText(content + " · Версия 1", { exact: true }).waitFor()
  assert(await field.isDisabled())

  assert(await createProject(pool, scope, scope.projectId, "Fictional locale project"))
  assert(await createContract(pool, scope, "Fictional English agreement", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  assert.equal((await changeContractLetterhead(pool, scope, { requestId: randomUUID(), base: 1, selection: { id: letterhead, version: 1 } })).revision, 2)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Fictional client copy" })
  assert(snapshot)
  const print = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "/versions/" + snapshot.id + "/print/content"
  const russianInterface = await page.request.get(print)
  assert.equal(russianInterface.status(), 200)
  const original = await russianInterface.text()
  assert.match(original, /<html lang="en-GB">/)
  assert.match(original, /Services &amp; delivery/)
  assert.match(original, /Contents/)
  assert.doesNotMatch(original, /colleague/)

  await page.goto(origin + "/workspace")
  await page.getByLabel("Язык интерфейса", { exact: true }).selectOption("en-GB")
  await button(page, "Применить язык").click()
  await page.getByRole("heading", { name: "Organisations", exact: true }).waitFor()
  await page.goto(workspace + "/letterheads?letterhead=" + letterhead + "&version=1")
  await page.getByRole("heading", { name: "Letterheads", exact: true }).waitFor()
  await page.getByText(content + " · Version 1", { exact: true }).waitFor()
  assert.equal(await page.getByLabel("First-page heading line", { exact: true }).inputValue(), heading)
  assert.equal(await (await page.request.get(print)).text(), original)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
