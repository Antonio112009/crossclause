// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { clauseTitleLimit } from "../../../src/lib/contract.ts"
import { changeContractDraftingBrief, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listContractSnapshots } from "../../../src/server/contract-snapshots.ts"
import { createProject } from "../../../src/server/projects.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { chooseInsert, openPanelTab, panelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const adminUrl = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(adminUrl.hostname, "127.0.0.1")
adminUrl.username = "postgres"
adminUrl.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminUrl.href })
const browser = await chromium.launch()
const screenshots = process.env.CROSSCLAUSE_EDITOR_SCREENSHOTS
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const inside = (page, selector) => page.locator(selector).evaluateAll(controls => controls.every(control => {
  const { left, right, width } = control.getBoundingClientRect()
  return !width || (left >= 0 && right <= window.innerWidth)
}))
// A phone keeps one toolbar line, and its menus hold every command that the line leaves out.
async function phoneToolbar(page, names) {
  await page.setViewportSize({ width: 390, height: 844 })
  const toolbar = page.locator(".workspace > .editor-bar")
  const shown = toolbar.getByRole("button").filter({ visible: true })
  assert((await toolbar.boundingBox()).height < 60, "The phone toolbar must take one line")
  assert(await inside(page, ".topbar a, .topbar button, .editor-bar button"))
  await page.locator(".clause-body p").first().click()
  const labels = await shown.evaluateAll(controls => controls.map(control => control.getAttribute("aria-label") ?? control.textContent.trim()))
  assert.deepEqual(labels, names.toolbar)
  for (const [name, commands] of [[names.insert, names.insertItems], [names.format, names.formatItems]]) {
    await toolbar.getByRole("button", { name, exact: true }).click()
    const menu = page.getByRole("menu")
    const items = menu.getByRole("menuitem").or(menu.getByRole("menuitemcheckbox"))
    await items.first().waitFor()
    assert.deepEqual(await items.allTextContents(), commands)
    assert(await inside(page, '[role="menu"]'))
    await page.keyboard.press("Escape")
    await menu.waitFor({ state: "hidden" })
  }
  await toolbar.getByRole("button", { name: names.toolbar[1], exact: true }).click()
  for (const name of names.view) await page.getByRole("menuitemcheckbox", { name, exact: true }).waitFor()
  await page.keyboard.press("Escape")
  await page.getByRole("menu").waitFor({ state: "hidden" })
}
const file = page => page.getByRole("button", { name: "File", exact: true })
const item = (page, name) => page.getByRole("menuitem", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const reader = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(9000)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  assert(await createProject(pool, scope, scope.projectId, "Northern regional framework procurement and long term supplier management"))
  assert(await createContract(pool, scope, "Editor contract details"))
  const brief = { transactionType: "Private consultancy", otherParty: "Private customer", documentLanguage: "Welsh" }
  assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base: 1, brief })).status, "saved")
  const parent = await createProjectFolder(pool, scope, randomUUID(), null, "Commercial")
  const child = await createProjectFolder(pool, scope, randomUUID(), parent.id, "North")
  assert.equal(await moveContractToFolder(pool, scope, { contractId: scope.contractId, folderId: child.id, version: 1 }), "saved")
  assert(await setContractTag(pool, scope, "Retainer", true))

  await owner.goto(contract)
  await owner.getByText("1 clause", { exact: true }).waitFor()
  const status = page => page.locator(".contract-status")
  const fullEditor = owner.locator(".workspace")
  const editorToolbar = fullEditor.locator(":scope > .editor-bar")
  const body = owner.getByTestId("canvas")
  await status(owner).getByText("3 open questions", { exact: true }).waitFor()
  assert.equal(await status(owner).getByRole("link").getAttribute("href"), new URL(contract).pathname + "/versions")
  await status(owner).locator('[title="Clause 1 · Introduction"]').waitFor()
  const bars = page => page.locator(".workspace").evaluate(workspace => {
    const area = workspace.querySelector(":scope > .work-area").getBoundingClientRect()
    const shown = [...workspace.children].map(child => child.getBoundingClientRect()).filter(box => box.height > 0)
    return [shown.filter(box => box.bottom <= area.top + 1).length, shown.filter(box => box.top >= area.bottom - 1).length]
  })
  const strip = owner.getByRole("navigation", { name: "Open contracts", exact: true })
  assert.equal(await strip.getByRole("link", { name: "Editor contract details", exact: true }).getAttribute("aria-current"), "page")
  assert.equal(await owner.locator(".breadcrumbs > a").getAttribute("href"), new URL(project).pathname)
  const questionsTab = panelTab(owner, "Questions")
  assert.equal(await questionsTab.getAttribute("aria-selected"), "false")
  await status(owner).getByRole("button", { name: "3 open questions", exact: true }).click()
  assert.equal(await questionsTab.getAttribute("aria-selected"), "true")
  await owner.waitForFunction(() => document.activeElement?.getAttribute("role") === "tab")
  await owner.setViewportSize({ width: 760, height: 768 })
  await owner.getByRole("button", { name: "Close inspector", exact: true }).click()
  const breadcrumbs = owner.locator(".topbar .breadcrumbs")
  const navigation = owner.locator(".topbar .header-end")
  const breadcrumbBounds = await breadcrumbs.boundingBox()
  const openerBounds = await breadcrumbs.getByRole("button").last().boundingBox()
  const navigationBounds = await navigation.boundingBox()
  assert(breadcrumbBounds && openerBounds && navigationBounds)
  assert(openerBounds.x + openerBounds.width <= navigationBounds.x)
  assert(breadcrumbBounds.x + breadcrumbBounds.width <= navigationBounds.x)
  assert(await breadcrumbs.locator(":scope > a").evaluate(name => name.scrollWidth > name.clientWidth))
  await owner.setViewportSize({ width: 390, height: 800 })
  assert(await inside(owner, ".topbar a, .topbar button, .editor-bar button"))
  await status(owner).locator("time.saved-at").waitFor()
  await capture(owner, "phone")
  await phoneToolbar(owner, { toolbar: ["File", "View · Write", "Undo", "Redo", "Insert", "Format"], insert: "Insert", format: "Format",
    insertItems: ["Link to another contract", "Footnote", "Text variable", "Table", "All commands ( / )"],
    formatItems: ["Bold", "Italic", "Bulleted list", "Numbered list", "Insert clause reference", "Mark dependent wording", "Split clause", "Merge with next clause"],
    view: ["Show outline", "Show inspector", "Dark theme"] })
  await owner.getByRole("button", { name: "Format", exact: true }).click()
  await owner.getByRole("menuitem", { name: "Insert clause reference", exact: true }).click()
  await owner.getByRole("dialog", { name: "Insert clause reference", exact: true }).waitFor()
  await owner.keyboard.press("Escape")
  await owner.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Format")
  await chooseInsert(owner, "Footnote")
  await owner.keyboard.press("Escape")
  await owner.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Insert")
  await owner.getByRole("button", { name: "View · Write", exact: true }).click()
  await owner.getByRole("menuitem", { name: "3 open questions", exact: true }).click()
  await owner.getByRole("complementary", { name: "Reference inspector" }).waitFor()
  assert.equal(await questionsTab.getAttribute("aria-selected"), "true")
  await owner.getByRole("button", { name: "Close inspector", exact: true }).click()
  await owner.waitForFunction(() => document.activeElement?.textContent === "View · Write")
  await owner.setViewportSize({ width: 900, height: 768 })
  assert.equal(await status(owner).getByText(/open questions?/).isVisible(), false)
  const view = owner.getByRole("button", { name: "View · Write", exact: true })
  await view.click()
  await owner.getByRole("menuitem", { name: "Revision 2", exact: true }).waitFor()
  const menu = owner.getByRole("menu")
  await menu.getByText("3 open questions", { exact: true }).waitFor()
  assert.deepEqual(await menu.getByRole("menuitemradio").allTextContents(), ["Write", "Read", "Structure", "Link map"])
  await menu.getByRole("menuitemcheckbox", { name: "Dark sheet", exact: true }).waitFor()
  await menu.getByRole("menuitemcheckbox", { name: "Show outline" }).click()
  const outlineOverlay = owner.getByRole("navigation", { name: "Document outline" })
  await outlineOverlay.waitFor({ state: "hidden" })
  await view.click()
  await owner.getByRole("menuitemcheckbox", { name: "Show outline" }).click()
  await outlineOverlay.waitFor()
  await view.click()
  await owner.getByRole("menuitemcheckbox", { name: "Show inspector" }).click()
  await owner.getByRole("complementary", { name: "Reference inspector" }).waitFor()
  await owner.getByRole("button", { name: "Close inspector" }).click()
  await owner.setViewportSize({ width: 768, height: 1024 })
  await owner.getByRole("navigation", { name: "Document outline" }).getByText("1 clause", { exact: true }).waitFor()
  assert.equal(await owner.locator(".outline-move").getByRole("button").count(), 5)
  assert(await inside(owner, ".outline-move button"))
  for (const { width, height } of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
    await owner.setViewportSize({ width, height })
    assert.deepEqual(await bars(owner), [3, 1])
    for (const name of ["Preview saved contract", "Download DOCX draft"]) {
      const control = editorToolbar.getByRole("button", { name, exact: true })
      assert.equal(await control.locator("span").isVisible(), width === 1280)
      assert.equal(await control.getAttribute("title"), name)
    }
    assert(await inside(owner, ".topbar a, .topbar button, .editor-bar button"))
    assert.doesNotMatch(await owner.locator(".topbar").innerText() + await editorToolbar.innerText(), /Saved|Unsaved|Saving/)
    const toolbarBounds = await editorToolbar.boundingBox()
    const canvasBounds = await body.boundingBox()
    const statusBounds = await status(owner).boundingBox()
    assert(toolbarBounds && canvasBounds && statusBounds)
    assert(toolbarBounds.height < 60 && toolbarBounds.y + toolbarBounds.height <= canvasBounds.y)
    assert(statusBounds.y >= canvasBounds.y + canvasBounds.height - 1 && statusBounds.y + statusBounds.height <= height)
    const outline = owner.getByRole("navigation", { name: "Document outline" })
    const bounds = await outline.boundingBox()
    const buttons = outline.locator(".outline-move").getByRole("button")
    assert.equal(await buttons.count(), 5)
    for (const button of await buttons.all()) {
      const box = await button.boundingBox()
      assert(box && box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= height)
    }
  }
  await body.locator(".paper-header .paper-metadata").getByText(/^Governing law/).waitFor()
  await body.locator(".clause-body p").first().click()
  const sheet = body.locator(".tiptap")
  const caret = await sheet.evaluate(element => {
    const { anchor, head } = element.editor.state.selection
    return { anchor, head }
  })
  assert.equal(caret.anchor, caret.head)
  const confirmedTime = await status(owner).locator("time.saved-at").getAttribute("datetime")
  assert(confirmedTime)
  await owner.route("**/events?*", route => route.abort("connectionreset"))
  await chooseDocumentView(owner, "Read")
  await status(owner).getByRole("status").filter({ hasText: /^Reconnecting…/ }).waitFor()
  assert.equal(await status(owner).locator("time.saved-at").getAttribute("datetime"), confirmedTime)
  assert.equal(await editorToolbar.getByText("Reconnecting…", { exact: true }).count(), 0)
  await owner.unroute("**/events?*")
  await chooseDocumentView(owner, "Structure")
  await chooseDocumentView(owner, "Write")
  await owner.waitForFunction(({ anchor, head }) => {
    const sheet = document.querySelector(".editor-document .tiptap")
    const selection = sheet?.editor?.state.selection
    return document.activeElement === sheet && selection?.anchor === anchor && selection.head === head
  }, caret)
  await status(owner).getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await file(owner).press("Enter")
  await item(owner, "Save version").waitFor()
  assert.equal(await item(owner, "Save").count(), 0)
  await item(owner, "Contract details").click()
  const details = page => page.getByRole("region", { name: "Contract details" })
  for (const value of [...Object.values(brief), "Project root / Commercial / North", "Retainer", "Draft"]) {
    await details(owner).getByText(value, { exact: true }).waitFor()
  }
  assert.equal(await details(owner).getByRole("link").count(), 3)
  await owner.getByRole("link", { name: "Back to draft" }).click()
  await file(owner).click()
  await item(owner, "Client preview").click()
  await owner.getByRole("dialog").waitFor()
  await owner.keyboard.press("Escape")
  await file(owner).click()
  const download = owner.waitForEvent("download")
  await item(owner, "Download Word document").click()
  assert.match((await download).suggestedFilename(), /\.docx$/)
  await editorToolbar.getByRole("status").getByText("DOCX download started", { exact: true }).waitFor()
  await file(owner).click()
  await item(owner, "Save version").click()
  await owner.getByLabel("Snapshot name for revision 2").fill("Initial terms")
  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 2, brief: { ...brief, otherParty: "Different private customer" },
  })).status, "saved")
  await owner.getByRole("button", { name: "Save snapshot" }).click()
  await owner.getByRole("link", { name: /Open snapshot Initial terms/ }).waitFor()
  assert.equal((await listContractSnapshots(pool, scope))[0].revision, 2)
  const revisions = owner.getByRole("region", { name: "Version history", exact: true })
  assert.equal(await revisions.getByRole("link", { name: "Open revision 2", exact: true }).count(), 0)
  await revisions.getByText("Saved revisions", { exact: true }).click()
  for (const number of [1, 2, 3]) {
    const row = revisions.getByRole("listitem").filter({ has: owner.getByRole("link", { name: "Open revision " + number, exact: true }) })
    await row.getByText(/Browser Owner/).waitFor()
    assert(await row.locator("time").getAttribute("datetime"))
  }
  await owner.goto(contract)
  await file(owner).click()
  assert.equal(await item(owner, "Tags").getAttribute("href"), new URL(contract).pathname + "/tags")
  await item(owner, "Versions").click()
  await owner.waitForURL(contract + "/versions?history=named")
  await owner.getByRole("link", { name: /Open snapshot Initial terms/ }).waitFor()
  assert.equal(await revisions.getByRole("link", { name: "Open revision 2", exact: true }).isVisible(), false)
  await owner.goto(contract + "?revision=2")
  await file(owner).click()
  await item(owner, "Current contract details").waitFor()
  assert.equal(await item(owner, "Save version").count(), 0)
  await owner.keyboard.press("Escape")

  // A second open revision adds a tab. Closing it returns to the draft.
  await strip.getByRole("link", { name: "Editor contract details", exact: true }).waitFor()
  assert.deepEqual(await bars(owner), [3, 1])
  await strip.getByRole("button", { name: "Close Editor contract details, revision 2", exact: true }).click()
  await owner.waitForURL(contract)
  await strip.getByRole("link", { name: "Editor contract details", exact: true }).waitFor()
  assert.equal(await strip.getByRole("listitem").count(), 1)

  await owner.goto(contract)
  await owner.route(contract, route => route.request().headers()["next-action"] ? route.abort("connectionreset") : route.continue())
  await owner.getByTestId("canvas").locator(".clause-body p").first().click()
  await owner.keyboard.insertText("Pending wording.")
  await status(owner).getByRole("status").filter({ hasText: /^Could not save/ }).waitFor()
  assert(await status(owner).locator("time.saved-at").getAttribute("datetime"))
  assert(await owner.locator(".tiptap").evaluate(element => document.activeElement === element))
  await file(owner).click()
  assert.equal(await item(owner, "Save version").getAttribute("aria-disabled"), "true")
  await owner.keyboard.press("Escape")
  await owner.unroute(contract)
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await file(owner).click()
  assert.match(await item(owner, "Save version").getAttribute("href"), /nameRevision=4#item-name$/)
  await owner.keyboard.press("Escape")
  const deepPrompt = "What should happen if the agreement and a schedule give different instructions?"
  const deepCard = owner.locator(".drafting-question").filter({ hasText: deepPrompt })
  await openPanelTab(owner, "Questions")
  await owner.getByLabel("Guidance level").selectOption("Deep Review")
  await deepCard.getByText("Record a decision", { exact: true }).click()
  await deepCard.getByLabel("Answer or reason").fill("Discuss priority with the project team.")
  await deepCard.getByRole("button", { name: "Defer", exact: true }).click()
  const history = owner.getByText("Saved decisions (1)", { exact: true })
  await history.waitFor()
  await status(owner).getByText("3 open questions", { exact: true }).waitFor()
  await history.click()
  await deepCard.getByText("Update decision", { exact: true }).click()
  await deepCard.getByLabel("Answer or reason").fill("Review priority before the next draft.")
  await deepCard.getByRole("button", { name: "Reopen question", exact: true }).click()
  await status(owner).getByText("4 open questions", { exact: true }).waitFor()
  await owner.getByLabel("Guidance level").selectOption("Balanced")
  await status(owner).getByText("4 open questions", { exact: true }).waitFor()
  await body.locator(".clause-body p").first().click()
  await owner.context().setOffline(true)
  await owner.keyboard.insertText("Offline wording.")
  await status(owner).getByRole("status").filter({ hasText: /^Could not save/ }).waitFor()
  assert(await sheet.evaluate(element => document.activeElement === element))
  await owner.context().setOffline(false)
  await status(owner).getByRole("status").filter({ hasText: /^Saved/ }).waitFor({ timeout: 20_000 })
  await editorToolbar.getByRole("button", { name: "Undo", exact: true }).click()
  await body.getByText("Offline wording.").waitFor({ state: "detached" })
  await editorToolbar.getByRole("button", { name: "Redo", exact: true }).click()
  await body.getByText("Offline wording.").waitFor()
  await owner.keyboard.press("ControlOrMeta+z")
  await body.getByText("Offline wording.").waitFor({ state: "detached" })
  await status(owner).getByRole("status").filter({ hasText: /^Saved/ }).waitFor()

  // Tags or a folder that fail to load are named as unavailable and leave the other details in place.
  for (const [table, kept] of [["contract_tag", "Project root / Commercial / North"], ["project_folder", "Retainer"]]) {
    await admin.query(`REVOKE SELECT ON crossclause.${table} FROM crossclause_app`)
    try {
      await owner.goto(contract + "/details")
      await details(owner).getByText("Unavailable", { exact: true }).waitFor()
      await details(owner).getByText(kept, { exact: true }).waitFor()
    } finally {
      await admin.query(`GRANT SELECT ON crossclause.${table} TO crossclause_app`)
    }
  }
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "File reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  assert.equal(await status(reader).getByText(/open questions?/).count(), 0)
  await reader.getByRole("button", { name: /^View · / }).click()
  await reader.getByRole("menuitemradio", { name: "Read", exact: true }).waitFor()
  assert.deepEqual(await reader.getByRole("menuitemradio").allTextContents(), ["Read", "Structure", "Link map"])
  await reader.keyboard.press("Escape")
  await file(reader).click()
  for (const name of ["Save version", "Download Word document", "Client preview"]) assert.equal(await item(reader, name).count(), 0)
  await item(reader, "Contract details").click()
  await details(reader).getByText("Retainer").waitFor()
  assert.equal(await details(reader).getByRole("link").count(), 0)
  assert.doesNotMatch(await reader.content(), /Private consultancy|private customer|Welsh|Review status/i)
  const response = await reader.goto(project + "/contracts/" + randomUUID() + "/details")
  assert.equal(response.status(), 404)
  await owner.goto(origin + "/workspace")
  await chooseLanguage(owner, "ru")
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(contract)
  await owner.getByText("1 пункт", { exact: true }).waitFor()
  const head = await readContract(pool, scope)
  const longTitle = "LIMITS ON LIABILITY, INDEMNITIES AND INSURANCE FOR EVERY SUPPLIER AND ADVISER ".repeat(3).slice(0, clauseTitleLimit).trim()
  head.draft.clauses[head.draft.order[0]].attrs.title = longTitle
  assert.equal((await saveContract(pool, scope, { base: head.revision, requestId: randomUUID(), draft: head.draft })).status, "saved")
  await owner.reload()
  await status(owner).getByText(/^\d+ открыт/).waitFor()
  await reader.goto(contract)
  await status(owner).getByText("1 коллега", { exact: true }).waitFor()
  for (const width of [1280, 1024]) {
    await owner.setViewportSize({ width, height: 768 })
    assert((await editorToolbar.boundingBox()).height < 60, `Russian toolbar at ${width}`)
    assert((await status(owner).boundingBox()).height < 45)
    assert(await inside(owner, ".topbar a, .topbar button, .editor-bar button, .contract-status a, .contract-status span"))
    await capture(owner, "russian-" + width)
  }
  await phoneToolbar(owner, { toolbar: ["Файл", "Вид · Правка", "Отменить", "Повторить", "Вставить", "Формат"],
    insert: "Вставить", format: "Формат",
    insertItems: ["Ссылка на другой договор", "Сноска", "Текстовая переменная", "Таблица", "Все команды ( / )"],
    formatItems: ["Полужирный", "Курсив", "Маркированный список", "Нумерованный список", "Вставить ссылку на пункт", "Отметить зависимость", "Разделить пункт",
      "Объединить со следующим пунктом"],
    view: ["Показать оглавление", "Показать ссылки", "Тёмная тема"] })
  await capture(owner, "russian-phone")
  await owner.setViewportSize({ width: 1024, height: 768 })
  const clause = status(owner).locator(".status-clause")
  assert.equal(await clause.getAttribute("title"), "Пункт 1 · " + longTitle)
  assert(await clause.evaluate(element => element.scrollWidth > element.clientWidth))
  await status(owner).getByText(/^Ред\. \d+$/).waitFor()
  await owner.getByRole("button", { name: "Файл", exact: true }).click()
  await item(owner, "Сведения о договоре").click()
  await owner.getByRole("heading", { name: "Сведения о договоре" }).waitFor()
  await owner.getByText("Welsh", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
