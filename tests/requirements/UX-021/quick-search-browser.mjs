// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const screenshots = process.env.CROSSCLAUSE_QUICK_SEARCH_SCREENSHOTS
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const trigger = page => page.getByRole("button", { name: "Open quick search", exact: true })
const dialog = page => page.getByRole("dialog", { name: "Quick search", exact: true })
const field = page => dialog(page).getByRole("searchbox")
const group = (page, name) => dialog(page).getByRole("region", { name, exact: true })
const result = (page, name, title) => group(page, name).getByRole("link", { name: title, exact: true })
const groups = page => dialog(page).getByRole("heading", { level: 3 }).allTextContents()

// A page can be visible before its scripts respond, so repeat the action until the dialog opens.
async function openWith(target, act) {
  for (let attempt = 1; ; attempt++) {
    await act()
    try {
      return await target.waitFor({ timeout: 750 })
    } catch (error) {
      if (attempt === 10) throw error
    }
  }
}
const press = (page, keys) => openWith(dialog(page), () => page.keyboard.press(keys))
const click = page => openWith(dialog(page), () => trigger(page).click({ timeout: 750 }).catch(() => {}))

async function searchFor(page, query) {
  const answer = page.waitForResponse(response => response.url().endsWith("/quick-search") &&
    decodeURIComponent(response.request().headers()["x-quick-search"]) === query)
  await field(page).fill(query)
  const response = await answer
  assert.equal(response.status(), 200)
  const found = await response.json()
  await dialog(page).getByText("Searching…", { exact: true }).waitFor({ state: "detached" })
  return found
}

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  assert.equal(await trigger(owner).count(), 0)
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = async name => {
    const scope = { organisationId, actorId, projectId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const contract = async (scope, title) => {
    const id = randomUUID()
    assert(await createContract(pool, { ...scope, contractId: id }, title))
    return `${organisation}/projects/${scope.projectId}/contracts/${id}`
  }
  const [harbour, hidden, old] = [await project("Harbour works"), await project("Confidential merger"), await project("Archived wharf")]
  await contract(old, "Wharf lease")
  // Nine later saves push this title out of the recent list.
  await contract(harbour, "Pilotage terms")
  await contract(hidden, "Secret services agreement")
  for (let berth = 1; berth <= 6; berth++) await contract(harbour, `Berth ${berth}`)
  await contract(harbour, "Crane hire")
  const services = await contract(harbour, "Services agreement")
  const russian = await contract(harbour, "Договор ПОДРЯДА")
  assert(await setProjectArchived(pool, old, 1, true))

  // Both keyboard layouts open the search, and dismissing it returns focus.
  await owner.reload()
  await trigger(owner).focus()
  await press(owner, "Control+k")
  await result(owner, "Contracts", "Договор ПОДРЯДА Harbour works").waitFor()
  assert.deepEqual(await groups(owner), ["Contracts", "Projects", "Sections", "Management"])
  await capture(owner, "recent")
  await owner.keyboard.press("Escape")
  await dialog(owner).waitFor({ state: "hidden" })
  assert(await trigger(owner).evaluate(button => button === document.activeElement))
  await trigger(owner).dispatchEvent("keydown", { key: "л", code: "KeyK", ctrlKey: true })
  await result(owner, "Contracts", "Services agreement Harbour works").waitFor()

  assert.equal(await group(owner, "Contracts").getByRole("link").count(), 8)
  assert.equal(await dialog(owner).getByRole("link", { name: /Pilotage/ }).count(), 0)
  await owner.route("**/quick-search", async route => { await new Promise(done => setTimeout(done, 400)); await route.continue() })
  await field(owner).fill("pilotage")
  await dialog(owner).getByText("Searching…", { exact: true }).waitFor()
  assert.equal(await dialog(owner).getByText("Nothing found.", { exact: true }).count(), 0)
  await result(owner, "Contracts", "Pilotage terms Harbour works").waitFor()
  await owner.unroute("**/quick-search")

  // Words from the title and the project name match in any order. Enter opens the first result.
  await searchFor(owner, "harb SERV")
  await result(owner, "Contracts", "Services agreement Harbour works").waitFor()
  assert.deepEqual(await groups(owner), ["Contracts"])
  await capture(owner, "typed")
  await owner.keyboard.press("Enter")
  await owner.waitForURL(services)
  await owner.getByRole("textbox").first().waitFor()
  assert.equal(await trigger(owner).count(), 0)
  await openWith(owner.getByRole("dialog", { name: "Commands", exact: true }), () => owner.keyboard.press("Control+k"))
  await owner.goto(organisation)
  await click(owner)
  await searchFor(owner, "подряда")
  await result(owner, "Contracts", "Договор ПОДРЯДА Harbour works").click()
  await owner.waitForURL(russian)

  // A project opens by its own name. The list stops at eight.
  for (let pier = 1; pier <= 9; pier++) await project(`Pier ${pier}`)
  await owner.goto(organisation)
  await click(owner)
  assert.equal((await searchFor(owner, "pier")).projects.length, 8)
  assert.equal(await group(owner, "Projects").getByRole("link").count(), 8)
  await searchFor(owner, "works harbour")
  await result(owner, "Projects", "Harbour works").click()
  await owner.waitForURL(`${organisation}/projects/${harbour.projectId}`)

  // Sections of the project and its organisation, reached with the arrow keys.
  await owner.goto(`${organisation}/projects/${harbour.projectId}`)
  await click(owner)
  await searchFor(owner, "clients")
  assert.deepEqual(await groups(owner), ["Harbour works"])
  await searchFor(owner, "se")
  await result(owner, "Management", "Security").waitFor()
  await owner.keyboard.press("ArrowDown")
  await owner.keyboard.press("ArrowUp")
  assert(await field(owner).evaluate(input => input === document.activeElement))
  await searchFor(owner, "security")
  await owner.keyboard.press("ArrowDown")
  await owner.keyboard.press("Enter")
  await owner.waitForURL(organisation + "/security")
  await dialog(owner).waitFor({ state: "hidden" })

  await click(owner)
  for (const absent of ["wharf", "no such words", "%"]) {
    assert.deepEqual(await searchFor(owner, absent), { projects: [], contracts: [] })
    await dialog(owner).getByText("Nothing found.", { exact: true }).waitFor()
  }
  assert(!owner.url().includes("wharf"))

  // A failed list keeps the sections usable.
  await owner.route("**/quick-search", route => route.fulfill({ status: 503, body: "{}" }))
  await field(owner).fill("members")
  await dialog(owner).getByText("Projects and contracts are unavailable. You can still open a section.", { exact: true }).waitFor()
  await owner.keyboard.press("Enter")
  await owner.waitForURL(organisation + "/members")
  await owner.unroute("**/quick-search")

  await owner.setViewportSize({ width: 390, height: 800 })
  await click(owner)
  await result(owner, "Projects", "Harbour works").waitFor()
  assert.equal(await trigger(owner).locator("span").isVisible(), false)
  assert(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await capture(owner, "narrow")
  await owner.keyboard.press("Escape")
  await owner.setViewportSize({ width: 1280, height: 800 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const reader = await context.newPage()
  reader.setDefaultTimeout(7500)
  const harbourUrl = `${organisation}/projects/${harbour.projectId}`
  await owner.goto(harbourUrl + "/people")
  await registerColleague(owner, reader, { name: "Quick reader", email: "quick-reader@example.test", role: "reader", password })
  await enrolFirstSession(reader, { origin, email: "quick-reader@example.test", password })
  await reader.goto(harbourUrl)
  await press(reader, "Meta+k")
  await result(reader, "Contracts", "Services agreement Harbour works").waitFor()
  const offered = await dialog(reader).getByRole("link").allTextContents()
  for (const title of ["Manage access", "Project settings", "Security", "Members", "Open drafting questions"]) assert(!offered.includes(title), title)
  assert.deepEqual(await searchFor(reader, "secret"), { projects: [], contracts: [] })
  await dialog(reader).getByText("Nothing found.", { exact: true }).waitFor()
  assert.deepEqual(await searchFor(reader, "confidential"), { projects: [], contracts: [] })
  await dialog(reader).getByText("Nothing found.", { exact: true }).waitFor()

  // Revoking the grant applies to the next search in a page that is already open.
  assert.equal((await searchFor(reader, "services")).contracts.length, 1)
  const person = (await listProjectAccess(pool, harbour)).find(item => item.email === "quick-reader@example.test")
  assert(await revokeProjectAccess(pool, harbour, person.id, person.grantVersion))
  const stale = await result(reader, "Contracts", "Services agreement Harbour works").getAttribute("href")
  assert.equal((await reader.request.get(new URL(stale, origin).href)).status(), 404)
  assert.deepEqual(await searchFor(reader, "services harbour"), { projects: [], contracts: [] })
  assert.equal(await dialog(reader).getByRole("link", { name: /Services agreement|Harbour works/ }).count(), 0)
  await context.close()

  // The account's language applies to the search and its sections.
  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(organisation)
  const translated = owner.getByRole("dialog", { name: "Быстрый поиск", exact: true })
  await openWith(translated, () => owner.getByRole("button", { name: "Открыть быстрый поиск", exact: true })
    .click({ timeout: 750 }).catch(() => {}))
  await translated.getByRole("searchbox").fill("участ")
  await translated.getByRole("link", { name: "Участники", exact: true }).waitFor()

  const route = `${origin}/api/organisations/${organisationId}/quick-search`
  assert.equal((await fetch(route)).status, 401)
  assert.equal((await owner.request.get(route, { headers: { "x-quick-search": "%" } })).status(), 400)
} finally {
  await browser.close()
  await pool.end()
}
