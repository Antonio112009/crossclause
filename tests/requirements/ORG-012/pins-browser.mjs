// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listPinnedContractIds, setContractPin } from "../../../src/server/contract-pins.ts"
import { readContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  const reader = await browser.newPage()
  const editor = await browser.newPage()
  for (const browserPage of [page, reader, editor]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const link = (root, name) => root.getByRole("link", { name, exact: true })
  const shared = root => root.getByRole("region", { name: "Shared pins" })
  const title = "Synthetic pinned agreement"
  const ordinary = "Ordinary fixture agreement"
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Shared pins fixture")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Shared pins fixture", level: 1 }).waitFor()
  const project = page.url()
  for (const name of [ordinary, title]) {
    await page.goto(project)
    await page.getByLabel("Contract title", { exact: true }).fill(name)
    await button(page, "Create blank draft").click()
    await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  }
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const original = await readContract(pool, scope)
  await page.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Pin Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const writer = { email: "editor@example.test", name: "Pin Editor", role: "editor", password }
  await registerColleague(page, editor, writer)
  await enrolFirstSession(editor, { origin, ...writer })
  const member = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  assert(member)
  const readerScope = { ...scope, actorId: member.id }

  await page.goto(project)
  await button(page, "Pin " + title).click()
  await link(shared(page), title).waitFor()
  assert.equal(await button(shared(page), "Pin " + title).getAttribute("aria-pressed"), "true")
  await button(shared(page), "Favourite " + title).click()
  await button(shared(page), "Favourite " + title).and(page.locator('[aria-pressed="true"]')).waitFor()
  await link(page, "Favourites").click()
  await page.waitForURL(project + "?view=favourites")
  await button(page, "Cards").click()
  await link(shared(page), title).waitFor()
  assert.equal(await link(page, title).count(), 1)
  assert.equal(await link(page, ordinary).count(), 0)
  assert.deepEqual(await Promise.all([setContractPin(pool, scope, true), setContractPin(pool, scope, true)]), ["saved", "saved"])

  await reader.goto(project)
  await link(shared(reader), title).waitFor()
  assert.equal(await button(reader, "Pin " + title).count(), 0)
  assert.deepEqual(await listPinnedContractIds(pool, readerScope), [contractId])
  assert.equal(await setContractPin(pool, readerScope, false), "unavailable")
  await link(reader, "Favourites").click()
  await reader.getByText("No favourites in this project.", { exact: true }).waitFor()
  assert.equal(await shared(reader).count(), 0)

  await editor.goto(project)
  await button(shared(editor), "Pin " + title).click()
  await shared(editor).waitFor({ state: "hidden" })
  await page.reload()
  await shared(page).waitFor({ state: "hidden" })
  await link(page, title).waitFor()
  await button(page, "Pin " + title).click()
  await link(shared(page), title).waitFor()

  const folder = await createProjectFolder(pool, scope, randomUUID(), null, "Pinned file folder")
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: folder.id, version: 1 }), "saved")
  await page.reload()
  const href = await link(shared(page), title).getAttribute("href")
  assert.equal(new URL(href, origin).href, contract)
  const preserved = await readContract(pool, scope)
  assert.deepEqual(preserved, original)
  await button(shared(page), "Pin " + title).click()
  await shared(page).waitFor({ state: "hidden" })
  await link(page, title).waitFor()
  assert.equal(await link(page, title).count(), 1)
  assert.deepEqual(await listPinnedContractIds(pool, readerScope), [])
  await reader.goto(project)
  assert.equal(await shared(reader).count(), 0)
  assert.equal(await link(reader, title).count(), 1)

  await button(page, "Pin " + title).click()
  await link(shared(page), title).waitFor()
  await page.goto(project + "/people")
  await button(page, "Remove access for " + invitee.name).click()
  await button(page, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  const denied = await reader.request.get(project)
  assert.equal(denied.status(), 404)
  assert(!(await denied.text()).includes(title))
  assert.deepEqual(await listPinnedContractIds(pool, readerScope), [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
