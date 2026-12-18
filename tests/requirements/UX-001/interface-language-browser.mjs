// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const heading = (page, name) => page.getByRole("heading", { name, exact: true, level: 1 })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  const recovery = await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await heading(page, "Organisations").waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "en-GB")
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "English synthetic project"))
  const title = "Synthetic English agreement"
  assert(await createContract(pool, scope, title, undefined, { code: "EW" }))
  const initial = await readContract(pool, scope)
  const draft = initial.draft
  const wording = "The parties will exchange signed copies."
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const isolation = await readOrganisationIsolation(pool, scope)
  if (isolation.isolated) assert.equal(await changeOrganisationIsolation(pool, scope, isolation.version, false), "saved")
  const project = workspace + "/projects/" + scope.projectId
  await page.goto(project + "/people")
  const reader = { email: "ui-language-reader@example.test", name: "Synthetic Language Reader", role: "reader", password }
  const register = await browser.newPage()
  register.setDefaultTimeout(7500)
  await registerColleague(page, register, reader)
  await register.close()

  await page.goto(home)
  await page.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(page, "Apply language").click()
  await heading(page, "Организации").waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "ru")
  await page.getByText("0 открытых пометок к пунктам", { exact: true }).waitFor()
  await page.getByText("Сохранены правки", { exact: true }).waitFor()
  await page.getByText(title, { exact: true }).waitFor()
  const [preference] = (await page.context().cookies()).filter(cookie => cookie.name.startsWith("crossclause_language_"))
  assert.equal(preference.value, "ru")
  assert.equal(preference.httpOnly, true)
  await page.reload()
  await heading(page, "Организации").waitFor()
  await page.goto(workspace)
  await page.getByRole("link", { name: "Поиск по организации", exact: true }).waitFor()
  await page.getByRole("heading", { name: "Проекты", exact: true }).waitFor()
  await page.getByRole("link", { name: "English synthetic project", exact: true }).click()
  await page.getByRole("heading", { name: "Договоры", exact: true }).waitFor()
  await page.getByLabel("Название договора", { exact: true }).waitFor()
  await page.getByLabel("Применимое право", { exact: true }).waitFor()
  const layout = page.getByRole("group", { name: "Вид списка договоров", exact: true })
  await button(layout, "Карточки").click()
  await page.locator("[data-layout=cards]").getByRole("link", { name: title, exact: true }).waitFor()
  const favourite = button(page, `Избранное · ${title}`)
  await favourite.click()
  await page.waitForFunction(label => document.querySelector(`[aria-label="${label}"]`)?.getAttribute("aria-pressed") === "true",
    `Избранное · ${title}`)
  await page.getByRole("link", { name: "Избранное", exact: true }).click()
  await page.getByRole("link", { name: title, exact: true }).waitFor()
  const contract = project + "/contracts/" + scope.contractId
  await page.goto(contract)
  await heading(page, title).waitFor()
  await page.getByText(wording, { exact: true }).waitFor()
  await page.getByText("Применимое право · England and Wales", { exact: true }).waitFor()
  const previewHref = contract + "/preview?revision=2"
  const savedPreview = await page.request.get(previewHref)
  assert.equal(savedPreview.status(), 200)
  const savedDocument = await savedPreview.text()
  await page.route(previewHref, route => route.fulfill({ status: 503, body: "Unavailable" }))
  await button(page, "Открыть предпросмотр сохранённого договора").click()
  const preview = page.getByRole("dialog", { name: "Предпросмотр для клиента", exact: true })
  await preview.getByRole("alert").getByText("Не удалось загрузить сохранённый документ.", { exact: true }).waitFor()
  await page.unroute(previewHref)
  await button(preview, "Обновить предпросмотр").click()
  const document = preview.frameLocator('iframe[title="Сохранённый документ для клиента"]')
  await document.getByText(wording, { exact: true }).waitFor()
  await preview.getByText("Сохранённая редакция 2", { exact: true }).waitFor()
  const print = button(preview, "Печать или сохранение в PDF")
  await print.waitFor()
  const previewTab = preview.getByRole("link", { name: "Открыть в новой вкладке", exact: true })
  await previewTab.waitFor()
  const desktopViewport = page.viewportSize()
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await previewTab.waitFor()
    assert(await preview.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth))
    for (const action of [previewTab, print]) {
      const bounds = await action.boundingBox()
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width)
    }
  }
  await button(preview, "Закрыть предпросмотр").click()
  await preview.waitFor({ state: "hidden" })
  await page.setViewportSize(desktopViewport)

  const paragraph = page.getByTestId("canvas").locator(".tiptap p").filter({ hasText: wording })
  await paragraph.click()
  await button(page, "Вставить текстовую переменную").click()
  const variableForm = page.getByRole("dialog", { name: "Вставить текстовую переменную", exact: true })
  await variableForm.getByLabel("Текстовое значение", { exact: true }).waitFor()
  await button(variableForm, "Загрузить метки сохранённых версий").click()
  await variableForm.getByRole("status").getByText("Нет сохранённых меток версий для вставки.", { exact: true }).waitFor()
  await button(variableForm, "Закрыть форму переменной").click()
  await variableForm.waitFor({ state: "hidden" })
  await paragraph.click()
  await button(page, "Вставить в договор").click()
  const menu = page.getByRole("dialog", { name: "Вставка в позиции курсора", exact: true })
  const search = menu.getByRole("textbox", { name: "Поиск по командам вставки", exact: true })
  const footnote = menu.getByRole("button", { name: /\/footnote.*Добавить сноску/ })
  await search.fill("СНОСКУ")
  await footnote.waitFor()
  assert.equal(await menu.getByRole("button", { name: /\/reference/ }).count(), 0)
  await search.fill("footnote")
  await footnote.waitFor()
  const rename = menu.getByRole("button", { name: /\/heading.*Переименовать текущий пункт/ })
  await search.fill("ПЕРЕИМЕНОВАТЬ")
  await rename.waitFor()
  await search.fill("heading")
  await rename.waitFor()
  await search.fill("запрос без совпадений")
  await menu.getByText("Подходящих команд вставки нет.", { exact: true }).waitFor()
  await button(menu, "Закрыть меню вставки").click()
  await menu.waitFor({ state: "hidden" })
  await paragraph.waitFor()

  await button(page, "Открыть команды").click()
  const palette = page.getByRole("dialog", { name: "Команды", exact: true })
  const commands = palette.getByRole("searchbox", { name: "Поиск по командам, пунктам и вкладкам", exact: true })
  await commands.fill("историю")
  await button(palette, "Открыть историю версий").waitFor()
  await commands.fill("пункт 1")
  await palette.getByRole("button", { name: /Пункт 1.*Introduction/ }).waitFor()
  await commands.fill("Clause 1")
  await palette.getByRole("button", { name: /Пункт 1.*Introduction/ }).waitFor()
  await commands.press("Enter")
  await palette.waitFor({ state: "hidden" })
  await paragraph.waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  const destinationName = "Synthetic alternative organisation"
  const destination = await createOrganisation(pool, { actorId, organisationId: randomUUID() }, destinationName)
  assert(destination)
  const switcher = button(page, "Сменить организацию")
  const switchDialog = page.getByRole("dialog", { name: "Сменить организацию", exact: true })
  await switcher.click()
  await button(switchDialog, destinationName).waitFor()
  await button(switchDialog, "Закрыть список организаций").click()
  await switchDialog.waitFor({ state: "hidden" })
  await paragraph.waitFor()
  await switcher.click()
  await button(switchDialog, destinationName).click()
  await page.waitForURL(home + "/" + destination.id)
  await heading(page, destinationName).waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "ru")

  await page.goto(home)
  await button(page, "Выйти").click()
  await page.waitForURL("**/sign-in")
  await enrolFirstSession(page, { origin, ...reader })
  await heading(page, "Organisations").waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "en-GB")
  await button(page, "Sign out").click()
  await page.waitForURL("**/sign-in")
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test")
  await page.getByLabel("Password", { exact: true }).fill(password)
  await button(page, "Sign in").click()
  await button(page, "Use a recovery code").click()
  await page.getByLabel("Recovery code", { exact: true }).fill(recovery)
  await button(page, "Verify").click()
  await heading(page, "Организации").waitFor()
  await page.getByLabel("Язык интерфейса", { exact: true }).selectOption("en-GB")
  await button(page, "Применить язык").click()
  await heading(page, "Organisations").waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"), "en-GB")
  await page.goto(project)
  await page.getByRole("heading", { name: "Contracts", exact: true }).waitFor()
  await page.locator("[data-layout=cards]").getByRole("link", { name: title, exact: true }).waitFor()
  assert.equal(await button(page, `Favourite ${title}`).getAttribute("aria-pressed"), "true")
  assert.equal(await (await page.request.get(previewHref)).text(), savedDocument)
  await page.goto(contract)
  await button(page, "Preview saved contract").waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
