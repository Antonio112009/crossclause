// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract as createStoredContract, saveContract } from "../../../src/server/contracts.ts"
import { recentOrganisationActivity } from "../../../src/server/organisation-activity.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  const reader = await browser.newPage()
  for (const browserPage of [page, reader]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const feed = root => root.getByRole("region", { name: "Recent document activity" })
  const activity = (root, title) => feed(root).getByRole("link", { name: new RegExp(title) })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const home = origin + "/workspace"
  const checkbox = page.getByRole("checkbox", { name: "Keep this organisation isolated" })
  async function setIsolation(isolated) {
    await page.goto(organisation)
    await checkbox.setChecked(isolated)
    await button(page, "Save isolation setting").click()
    await page.getByText(isolated ? "On" : "Off", { exact: true }).waitFor()
  }
  await setIsolation(false)
  await page.goto(home)
  await feed(page).getByText("No saved document activity.", { exact: true }).waitFor()
  await setIsolation(true)
  await feed(page).getByText("No saved document activity.", { exact: true }).waitFor()

  async function createContract(projectName, title) {
    await page.goto(organisation)
    await page.getByLabel("Project name").fill(projectName)
    await button(page, "Create project").click()
    await page.getByRole("heading", { name: projectName, level: 1 }).waitFor()
    const project = page.url()
    await page.getByLabel("Contract title", { exact: true }).fill(title)
    await button(page, "Create blank draft").click()
    await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
    return { project, contract: page.url() }
  }

  const allowedTitle = "Visible agreement fixture"
  const restrictedTitle = "Private agreement fixture"
  const allowed = await createContract("Visible activity project", allowedTitle)
  const restricted = await createContract("Private activity project", restrictedTitle)
  const [, , organisationId, , projectId, , contractId] = new URL(allowed.contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const draft = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")

  await page.goto(organisation)
  await activity(page, allowedTitle).waitFor()
  await activity(page, restrictedTitle).waitFor()
  assert.equal(await feed(page).getByRole("link").count(), 2)
  assert.match(await feed(page).getByRole("link").first().innerText(), new RegExp(allowedTitle))
  const link = activity(page, allowedTitle)
  assert.match(await link.innerText(), /Browser Owner\s+Saved edits/)
  assert.match(await link.locator("time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T/)
  assert.equal(new URL(await link.getAttribute("href"), origin).href, allowed.contract + "?revision=2")
  assert.equal(new URL(await activity(page, restrictedTitle).getAttribute("href"), origin).href, restricted.contract + "?revision=1")
  await page.goto(home)
  assert.equal(await feed(page).count(), 0)
  assert.equal(await page.getByText(allowedTitle, { exact: true }).count(), 0)

  await page.goto(allowed.project + "/people")
  const invitee = { email: "reader@example.test", name: "Activity Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const readerAccess = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  assert(readerAccess)
  await setIsolation(false)
  await page.goto(home)
  assert.equal(new URL(await activity(page, allowedTitle).getAttribute("href"), origin).href, allowed.contract + "?revision=2")
  await reader.goto(home)
  assert.equal(await feed(reader).count(), 0)
  assert.equal(await recentOrganisationActivity(pool, { ...scope, actorId: readerAccess.id }, "home"), null)
  await activity(page, restrictedTitle).waitFor()
  const archivedProject = new URL(restricted.project).pathname.split("/").at(-1)
  assert.equal(await setProjectArchived(pool, { ...scope, projectId: archivedProject }, 1, true), "saved")
  const archived = await recentOrganisationActivity(pool, scope, "home")
  assert.equal(archived.some(item => item.projectId === archivedProject), false)
  const extraScope = { ...scope, contractId: randomUUID() }
  assert(await createStoredContract(pool, extraScope, "More recent agreement"))
  assert(await createStoredContract(pool, { ...scope, contractId: randomUUID() }, "Newest agreement"))
  await page.reload()
  await feed(page).getByRole("link", { name: /Newest agreement/ }).waitFor()
  assert.equal(await feed(page).getByRole("link").count(), 3)
  assert.equal(await activity(page, restrictedTitle).count(), 0)
  const current = page.getByRole("link", { name: "Open current draft", exact: true })
  assert.equal(new URL(await current.getAttribute("href"), origin).href, (await feed(page).getByRole("link").first().evaluate(link => link.href)).split("?")[0])
  const organisationCard = page.getByRole("link", { name: /Browser Fixture Studio/ })
  await organisationCard.click()
  await page.waitForURL(organisation)
  const visibleVersion = await readOrganisationIsolation(pool, scope)
  assert.equal(await changeOrganisationIsolation(pool, scope, visibleVersion.version, true), "saved")
  const nextHome = () => page.waitForResponse(response => response.url() === home && response.request().isNavigationRequest())
  const navigations = []
  const observe = request => navigations.push(`${request.isNavigationRequest() ? "document" : "fetch"} ${new URL(request.url()).pathname}`)
  page.on("request", observe)
  const backRequest = nextHome()
  const back = await page.goBack({ waitUntil: "commit" })
  try {
    assert.equal((await backRequest).status(), 200)
  } catch (error) {
    throw new Error(`Visited ${new URL(page.url()).pathname}; result ${back?.status() ?? "same document"}; requests ${navigations.join(", ")}`, { cause: error })
  } finally {
    page.off("request", observe)
  }
  await organisationCard.waitFor()
  assert.equal(await feed(page).count(), 0)
  assert.equal(await page.getByText(allowedTitle, { exact: true }).count(), 0)

  const hiddenVersion = await readOrganisationIsolation(pool, scope)
  assert.equal(await changeOrganisationIsolation(pool, scope, hiddenVersion.version, false), "saved")
  await page.reload()
  await activity(page, allowedTitle).waitFor()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  await activity(page, allowedTitle).waitFor({ state: "hidden" })
  assert.equal(await organisationCard.isVisible(), false)
  const cachedVersion = await readOrganisationIsolation(pool, scope)
  assert.equal(await changeOrganisationIsolation(pool, scope, cachedVersion.version, true), "saved")
  const restoredRequest = nextHome()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  assert.equal((await restoredRequest).status(), 200)
  await organisationCard.waitFor()
  assert.equal(await recentOrganisationActivity(pool, scope, "home"), null)
  assert.equal(await feed(page).count(), 0)
  assert.equal(await page.getByText(allowedTitle, { exact: true }).count(), 0)
  await reader.goto(organisation)
  const readerLink = activity(reader, allowedTitle)
  await readerLink.waitFor()
  assert.equal(await activity(reader, restrictedTitle).count(), 0)
  const edited = structuredClone(draft)
  edited.clauses.payment.content[0].content[0].text = "Saved after the activity page was opened."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: edited })).status, "saved")
  await readerLink.click()
  await reader.waitForURL(allowed.contract + "?revision=2")
  await reader.getByText("Revision 2 · Read only", { exact: true }).waitFor()
  assert.equal(await reader.getByText("Saved after the activity page was opened.", { exact: false }).count(), 0)

  await page.goto(allowed.project + "/people")
  await button(page, "Remove access for " + invitee.name).click()
  await button(page, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  const denied = await reader.request.get(organisation)
  assert([200, 404].includes(denied.status()))
  assert(!(await denied.text()).includes(allowedTitle))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
