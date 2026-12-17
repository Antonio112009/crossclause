// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listFavouriteContractIds, setContractFavourite } from "../../../src/server/contract-favourites.ts"
import { readContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  const button = (page, name) => page.getByRole("button", { name, exact: true })
  const link = (page, name) => page.getByRole("link", { name, exact: true })
  const pressed = (page, title, value) => button(page, "Favourite " + title).and(page.locator(`[aria-pressed="${value}"]`))
    .waitFor()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Personal shortcuts project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Personal shortcuts project" }).waitFor()
  const project = owner.url()
  const title = "Synthetic favourite agreement"
  const otherTitle = "Another visible agreement"
  for (const name of [title, otherTitle]) {
    await owner.goto(project)
    await owner.getByLabel("Contract title", { exact: true }).fill(name)
    await button(owner, "Create blank draft").click()
    await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  }
  await owner.goto(project)
  const contract = new URL(await link(owner, title).getAttribute("href"), origin).href
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Favourite Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const actor = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  assert(actor)
  const readerScope = { ...scope, actorId: actor.id }

  await owner.goto(project)
  await button(owner, "Favourite " + title).click()
  await pressed(owner, title, true)
  await link(owner, "Favourites").click()
  await owner.waitForURL(project + "?view=favourites")
  await link(owner, title).waitFor()
  assert.equal(await link(owner, otherTitle).count(), 0)
  assert.equal(await link(owner, title).count(), 1)
  await owner.reload()
  await pressed(owner, title, true)

  await reader.goto(project)
  await pressed(reader, title, false)
  const hiddenRows = await withOrganisationRead(pool, readerScope, client =>
    client.query("SELECT FROM crossclause.contract_favourite WHERE account_id = $1", [scope.actorId]))
  assert.equal(hiddenRows.rowCount, 0)
  await reader.goto(project + "?view=favourites")
  await reader.getByText("No favourites in this project.", { exact: true }).waitFor()
  assert.equal(await link(reader, title).count(), 0)
  await link(reader, "All contracts").click()
  await button(reader, "Favourite " + title).click()
  await pressed(reader, title, true)
  assert.deepEqual(await Promise.all([
    setContractFavourite(pool, readerScope, true), setContractFavourite(pool, readerScope, true),
  ]), ["saved", "saved"])
  assert.deepEqual(await listFavouriteContractIds(pool, readerScope), [contractId])

  const revision = (await readContract(pool, scope)).revision
  const folder = await createProjectFolder(pool, scope, randomUUID(), null, "Later folder")
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: folder.id, version: 1 }), "saved")
  await owner.reload()
  assert.equal(new URL(await link(owner, title).getAttribute("href"), origin).href, contract)
  assert.equal((await readContract(pool, scope)).revision, revision)
  await button(owner, "Favourite " + title).click()
  await owner.getByText("No favourites in this project.", { exact: true }).waitFor()
  assert.deepEqual(await listFavouriteContractIds(pool, scope), [])
  assert.deepEqual(await listFavouriteContractIds(pool, readerScope), [contractId])

  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + invitee.name).click()
  await button(owner, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  const revoked = await reader.request.get(project + "?view=favourites")
  assert.equal(revoked.status(), 404)
  assert(!(await revoked.text()).includes(title))
  assert.deepEqual(await listFavouriteContractIds(pool, readerScope), [])
  assert.equal(await setContractFavourite(pool, readerScope, false), "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
