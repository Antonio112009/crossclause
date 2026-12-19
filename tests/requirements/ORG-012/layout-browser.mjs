// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { saveContract } from "../../../src/server/contracts.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 820, height: 900 }, hasTouch: true })
  const reader = await browser.newPage()
  for (const browserPage of [page, reader]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const link = (root, name) => root.getByRole("link", { name, exact: true })
  const layout = root => root.locator(".contract-list-layout")
  const names = ["Amber fixture terms", "Blue fixture terms"]
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Layout fixture")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Layout fixture", level: 1 }).waitFor()
  const project = page.url()
  for (const name of names.toReversed()) {
    await page.goto(project)
    await page.getByLabel("Contract title", { exact: true }).fill(name)
    await button(page, "Create blank draft").click()
    await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  }
  const mainContract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(mainContract).pathname.split("/")
  const scope = { organisationId, projectId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const draft = readDraft(null)
  const excerpt = "Visible saved thumbnail text."
  draft.clauses.definitions.content[0].content[0].text = excerpt
  assert.equal((await saveContract(pool, { ...scope, contractId }, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const thumbnail = root => layout(root).getByText(excerpt, { exact: true })
  await page.goto(project)
  await layout(page).getByRole("columnheader", { name: "Folder", exact: true }).waitFor()
  await page.setViewportSize({ width: 1280, height: 900 })
  const divider = page.getByRole("separator", { name: "Resize folder tree" })
  await divider.press("ArrowRight")
  assert.equal(await divider.getAttribute("aria-valuenow"), "280")
  await divider.press("Enter")
  await page.setViewportSize({ width: 820, height: 900 })
  await thumbnail(page).waitFor({ state: "hidden" })
  await button(page, "Favourite " + names[0]).click()
  await button(page, "Favourite " + names[0]).and(page.locator('[aria-pressed="true"]')).waitFor()
  await link(page, "Favourites").click()
  await page.waitForURL(project + "?view=favourites")
  const toggle = button(page, "Workspace navigation")
  const navigation = page.getByRole("navigation", { name: "Project navigation" })
  await link(navigation, "Folders").waitFor()
  await toggle.tap()
  await navigation.waitFor({ state: "hidden" })
  await link(layout(page), names[0]).waitFor()
  await toggle.tap()
  await navigation.waitFor()
  assert.equal(page.url(), project + "?view=favourites")
  await button(layout(page), "Cards").tap()
  await link(layout(page), names[0]).waitFor()
  assert.equal(await layout(page).getAttribute("data-layout"), "cards")
  await thumbnail(page).waitFor()
  assert.equal(await link(layout(page), names[1]).count(), 0)
  assert.equal(page.url(), project + "?view=favourites")
  await page.reload()
  await layout(page).and(page.locator('[data-layout="cards"]')).waitFor()
  await link(page, "All contracts").click()
  await page.waitForURL(project)
  for (const name of names) await link(layout(page), name).waitFor()
  assert.deepEqual(await layout(page).locator(".organisation-title strong").allTextContents(), names)
  assert.equal(await link(layout(page), names[1]).locator(".contract-card-sheet > span").count(), 0)
  const first = await link(layout(page), names[0]).boundingBox()
  const second = await link(layout(page), names[1]).boundingBox()
  assert(first && second && first.x < second.x && Math.abs(first.y - second.y) < 2)

  const folder = await createProjectFolder(pool, scope, randomUUID(), null, "Contract folder")
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: folder.id, version: 1 }), "saved")
  const folderUrl = project + "/folders?folder=" + folder.id
  await page.goto(folderUrl)
  await layout(page).and(page.locator('[data-layout="cards"]')).waitFor()
  await link(layout(page), names[0]).waitFor()
  await thumbnail(page).waitFor()
  assert.equal(await link(layout(page), names[1]).count(), 0)
  await layout(page).getByText("Move", { exact: true }).tap()
  const destination = layout(page).getByLabel("Destination folder", { exact: true })
  await destination.selectOption("root")
  await button(layout(page), "List").tap()
  assert.equal(page.url(), folderUrl)
  assert.equal(await layout(page).getAttribute("data-layout"), "list")
  assert.equal(await destination.inputValue(), "root")
  await button(layout(page), "Cancel").tap()
  await button(layout(page), "Cards").tap()
  const preference = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(value => value.startsWith("crossclause:contract-layout:"))
    return [key, localStorage.getItem(key)]
  })
  assert.equal(preference[1], "cards")

  await page.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Layout Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(project)
  await reader.evaluate(([key, value]) => localStorage.setItem(key, value), preference)
  await reader.reload()
  await link(layout(reader), names[0]).waitFor()
  assert.equal(await layout(reader).getAttribute("data-layout"), "list")

  await button(layout(reader), "Cards").click()
  await thumbnail(reader).waitFor()
  await page.reload()
  await button(page, "Remove access for " + invitee.name).click()
  await button(page, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  const revoked = await reader.request.get(project)
  assert.equal(revoked.status(), 404)
  assert(!(await revoked.text()).includes(excerpt))
  assert(!(await revoked.text()).includes(names[0]))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
