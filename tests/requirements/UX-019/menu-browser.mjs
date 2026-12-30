// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const screenshots = process.env.CROSSCLAUSE_MENU_SCREENSHOTS
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const studio = "Browser Fixture Studio"
const projectName = "Menu fixture project"
const menu = page => page.getByRole("navigation", { name: "Workspace menu", exact: true })
const toggle = page => page.getByRole("button", { name: "Workspace menu", exact: true })
const labels = async page => (await menu(page).getByRole("link").allTextContents()).map(label => label.trim())
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })

async function openEach(page, base, sections) {
  for (const [label, path] of sections) {
    await menu(page).getByRole("link", { name: label, exact: true }).click()
    await page.waitForURL(base + path)
    await menu(page).locator('[aria-current="page"]').getByText(label, { exact: true }).waitFor()
    assert.equal(await menu(page).locator("[aria-current]").count(), 1)
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1)
  }
}

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  owner.setDefaultTimeout(7500)
  await owner.goto(origin + "/sign-in")
  assert.equal(await menu(owner).count(), 0)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  assert.equal(await menu(owner).count(), 0)
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: studio, exact: true }).waitFor()
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = { organisationId, projectId: randomUUID(), actorId }
  assert(await createProject(pool, { organisationId, actorId }, project.projectId, projectName))
  const contractId = randomUUID()
  assert(await createContract(pool, { ...project, contractId }, "Menu fixture agreement"))
  const projectUrl = organisation + "/projects/" + project.projectId

  const shared = ["Organisations", "Projects", "Search organisation"]
  assert.deepEqual(await labels(owner), [...shared, "Memory & rechecks", "Contracts awaiting my review", "Open drafting questions", "Notifications",
    "Client directory", "Letterheads", "Company profile", "Members", "Security", "AI permissions"])
  await capture(owner, "organisation")
  await openEach(owner, organisation, [["Search organisation", "/search"], ["Memory & rechecks", "/memory"],
    ["Contracts awaiting my review", "/reviews"],
    ["Open drafting questions", "/questions"], ["Notifications", "/notifications"], ["Client directory", "/clients"],
    ["Letterheads", "/letterheads"], ["Company profile", "/profile"], ["Members", "/members"], ["Security", "/security"],
    ["AI permissions", "/ai"], ["Projects", ""]])

  await owner.goto(projectUrl)
  const projectSections = [studio, "Contracts", "Folders", "Link map", "Templates", "Search project", "Clients"]
  assert.deepEqual(await labels(owner), [...projectSections, "Manage access", "Project settings"])
  const bar = owner.getByRole("banner")
  assert.equal(await bar.getByRole("link", { name: projectName, exact: true }).getAttribute("href"), new URL(projectUrl).pathname)
  assert.equal(await bar.getByRole("link", { name: studio, exact: true }).getAttribute("href"), new URL(organisation).pathname)
  await bar.getByRole("link", { name: "Crossclause home", exact: true }).click()
  await owner.waitForURL(origin + "/workspace")
  await owner.goto(projectUrl)
  await capture(owner, "project")
  await openEach(owner, projectUrl, [["Folders", "/folders"], ["Link map", "/map"], ["Templates", "/templates"], ["Clients", "/clients"],
    ["Manage access", "/people"], ["Project settings", "/settings"], ["Contracts", ""]])
  await menu(owner).getByRole("link", { name: "Search project", exact: true }).click()
  await owner.waitForURL(organisation + "/search?project=" + project.projectId)
  assert.deepEqual(await labels(owner), [...projectSections, "Manage access", "Project settings"])
  await owner.goto(projectUrl + "/contracts/" + contractId + "/versions")
  assert.equal(await menu(owner).locator('[aria-current="true"]').textContent(), "Contracts")
  const contractPath = new URL(projectUrl).pathname + "/contracts/" + contractId
  const [clause] = Object.keys((await readContract(pool, { ...project, contractId })).draft.clauses)
  const { id: snapshot } = await nameContractSnapshot(pool, { ...project, contractId }, { id: randomUUID(), name: "Menu fixture version", revision: 1 })
  // Pages opened from the version history or the settings lead back there, and those lead back to the contract.
  for (const [page, back] of [["versions", ""], ["versions/search?revision=1", "/versions"], ["decisions", "/versions"],
    [`checks?snapshot=${snapshot}`, "/versions"], [`versions/${snapshot}/schedules`, "/versions"], [`versions/${snapshot}/print`, "/versions"],
    ["details", ""],
    ["notes", ""], ["tags", ""], ["settings", ""], ["settings/payment-instructions", "/settings"],
    [`proposals?clause=${clause}`, ""], [`rationale?clause=${clause}`, ""]]) {
    assert.equal((await owner.goto(origin + contractPath + "/" + page)).status(), 200, page)
    assert.deepEqual(await labels(owner), [...projectSections, "Manage access", "Project settings"], page)
    const href = await owner.locator("a.workspace-back").first().getAttribute("href")
    assert.equal(new URL(href, origin).pathname, contractPath + back, page)
  }
  const [marked, plain] = await Promise.all(["Contracts", "Folders"].map(label => menu(owner)
    .getByRole("link", { name: label, exact: true }).evaluate(link => {
      const { fontWeight, color } = getComputedStyle(link)
      return { fontWeight: Number(fontWeight), color }
    })))
  assert(marked.fontWeight > plain.fontWeight && marked.color !== plain.color)
  await owner.getByRole("banner").getByText(studio, { exact: true }).waitFor()
  await owner.getByRole("banner").getByRole("link", { name: "Notifications", exact: true }).click()
  await owner.waitForURL(organisation + "/notifications")

  await owner.goto(projectUrl)
  assert.equal(await toggle(owner).getAttribute("aria-expanded"), "true")
  await toggle(owner).click()
  await menu(owner).waitFor({ state: "hidden" })
  await owner.reload()
  await owner.getByRole("heading", { level: 1, name: projectName }).waitFor()
  assert.equal(await menu(owner).count(), 0)
  assert.equal(await toggle(owner).getAttribute("aria-expanded"), "false")
  await toggle(owner).click()
  await menu(owner).waitFor()

  await owner.setViewportSize({ width: 1024, height: 800 })
  await menu(owner).waitFor()
  await owner.setViewportSize({ width: 1023, height: 800 })
  await menu(owner).waitFor({ state: "hidden" })
  await owner.setViewportSize({ width: 390, height: 800 })
  assert.equal(await menu(owner).count(), 0)
  await toggle(owner).focus()
  await owner.keyboard.press("Enter")
  await menu(owner).waitFor()
  await capture(owner, "narrow")
  await menu(owner).getByRole("link", { name: "Folders", exact: true }).focus()
  await owner.keyboard.press("Enter")
  await owner.waitForURL(projectUrl + "/folders")
  await menu(owner).waitFor({ state: "hidden" })
  assert(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await owner.setViewportSize({ width: 1280, height: 800 })

  await menu(owner).waitFor()
  await owner.emulateMedia({ media: "print" })
  assert.equal(await menu(owner).count(), 0)
  await owner.emulateMedia({ media: null })
  await owner.goto(projectUrl + "/contracts/" + contractId)
  await owner.getByRole("textbox").first().waitFor()
  assert.equal(await menu(owner).count(), 0)

  // In a contract a narrower screen opens the menu over the page, and a click on the text or Escape closes it.
  for (const close of [() => owner.keyboard.press("Escape"), () => owner.getByRole("complementary", { name: "Reference inspector" }).click()]) {
    await toggle(owner).click()
    assert.deepEqual(await labels(owner), [...projectSections, "Manage access", "Project settings"])
    await close()
    await menu(owner).waitFor({ state: "hidden" })
  }
  await toggle(owner).click()
  await menu(owner).getByRole("link", { name: "Folders", exact: true }).click()
  await owner.waitForURL(projectUrl + "/folders")
  // A wide one keeps it beside the text and remembers the choice apart from the other pages.
  await owner.setViewportSize({ width: 1440, height: 900 })
  await owner.goto(projectUrl + "/contracts/" + contractId)
  await menu(owner).waitFor()
  assert.equal(await menu(owner).locator('[aria-current="true"]').textContent(), "Contracts")
  const [beside, text] = [await menu(owner).boundingBox(), await owner.getByTestId("canvas").boundingBox()]
  assert(beside.x + beside.width <= text.x)
  // The browser asks before a link in the menu leaves unsaved text.
  const contractUrl = projectUrl + "/contracts/" + contractId
  await owner.route(contractUrl, route => route.request().method() === "POST" ? route.abort() : route.continue())
  await owner.getByTestId("canvas").locator(".clause-body p").first().click()
  await owner.keyboard.insertText("Unsaved wording.")
  const warning = owner.waitForEvent("dialog")
  // The click ends only once the question is answered.
  const leaving = menu(owner).getByRole("link", { name: "Folders", exact: true }).click()
  const question = await warning
  assert.equal(question.type(), "beforeunload")
  await question.dismiss()
  await leaving
  assert.equal(owner.url(), contractUrl)
  await owner.unroute(contractUrl)
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).first().waitFor()
  await toggle(owner).click()
  await menu(owner).waitFor({ state: "hidden" })
  await owner.reload()
  await owner.getByRole("textbox").first().waitFor()
  assert.equal(await menu(owner).count(), 0)
  await owner.goto(projectUrl)
  await menu(owner).waitFor()
  await owner.setViewportSize({ width: 1280, height: 800 })

  const colleagues = [
    ["reader", ["Notifications"], ["Contracts", "Folders", "Link map", "Search project", "Clients"]],
    ["reviewer", ["Contracts awaiting my review", "Open drafting questions", "Notifications"],
      ["Contracts", "Folders", "Link map", "Search project", "Clients"]],
    ["editor", ["Memory & rechecks", "Open drafting questions", "Notifications"], ["Contracts", "Folders", "Link map", "Templates", "Search project", "Clients"]],
  ]
  for (const [role, organisationSections, sections] of colleagues) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    const email = `menu-${role}@example.test`
    await owner.goto(projectUrl + "/people")
    await registerColleague(owner, page, { name: "Menu " + role, email, role, password })
    await enrolFirstSession(page, { origin, email, password })
    await page.goto(organisation)
    assert.deepEqual(await labels(page), [...shared, ...organisationSections])
    if (role === "editor") await openEach(page, organisation, [["Memory & rechecks", "/memory"]])
    else {
      assert.equal((await page.goto(organisation + "/memory")).status(), 404)
      assert.equal(await page.locator(".memory-dashboard").count(), 0)
    }
    await page.goto(projectUrl)
    assert.deepEqual(await labels(page), [studio, ...sections])
    assert.equal((await page.goto(projectUrl + "/settings")).status(), 404)
    await context.close()
  }

  // The account's language applies to the menu.
  await owner.goto(origin + "/workspace")
  await chooseLanguage(owner, "ru")
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(projectUrl)
  const translated = owner.getByRole("navigation", { name: "Меню рабочего пространства", exact: true })
  assert.deepEqual((await translated.getByRole("link").allTextContents()).map(label => label.trim()),
    [studio, "Договоры", "Папки", "Карта связей", "Шаблоны", "Поиск по проекту", "Клиенты", "Доступ", "Настройки"])

  // Beside the menu the longer Russian labels still leave every bar of the editor on one line.
  await owner.context().clearCookies({ name: "crossclause-editor-menu" })
  await owner.setViewportSize({ width: 1440, height: 900 })
  await owner.goto(projectUrl + "/contracts/" + contractId)
  await translated.waitFor()
  for (const width of [1440, 1500, 1501, 1600]) {
    await owner.setViewportSize({ width, height: 900 })
    const bars = await owner.locator(".workspace").evaluate(workspace => [".contract-tabs", ".editor-bar", ".contract-status"].map(name => {
      const bar = workspace.querySelector(`:scope > ${name}`)
      return { name, height: bar.getBoundingClientRect().height, fits: bar.scrollWidth <= bar.clientWidth }
    }))
    assert(bars.every(({ height, fits }) => height < 52 && fits), `${width} px: ${JSON.stringify(bars)}`)
  }
} finally {
  await browser.close()
  await pool.end()
}
