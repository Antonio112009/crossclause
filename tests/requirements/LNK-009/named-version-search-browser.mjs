// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { changeContractGoverningLaw, createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { saveSnapshotDisplayLabel } from "../../../src/server/snapshot-display-labels.ts"
import { submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const results = page => page.getByRole("region", { name: "Named versions", exact: true })
const clientFilter = page => page.getByLabel("Project client", { exact: true })
const include = page => page.getByRole("checkbox", { name: "Include named versions", exact: true })
const searchButton = page => page.getByRole("button", { name: "Search", exact: true })
const none = async page => {
  await page.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await results(page).count(), 0)
}

async function search(page, query) {
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill(query)
  const [response] = await Promise.all([
    page.waitForResponse(item => item.request().method() === "POST" && Boolean(item.request().headers()["next-action"])),
    searchButton(page).click(),
  ])
  await response.finished()
  await searchButton(page).waitFor()
}

async function name(scope, title) {
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: title })
  assert(snapshot)
  return snapshot
}

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Visible versions"))
  assert(await createContract(pool, scope, "Meridian visible agreement", { id: "nda", version: 1 }, { code: "EW", customName: null }))
  assert(await setContractTag(pool, scope, "Dispatch", true))
  const snapshot = await name(scope, "Original lantern handover")
  const editLabel = (label, base) => saveSnapshotDisplayLabel(pool, scope, {
    snapshotId: snapshot.id, label, base, requestId: randomUUID(),
  })
  assert.equal(await editLabel("Superseded balsa wording", 0), "saved")
  assert.equal(await editLabel("Copper delivery handover", 1), "saved")
  assert(await submitSnapshotForReview(pool, scope, snapshot.id))
  const changedLaw = await changeContractGoverningLaw(pool, scope, {
    requestId: randomUUID(), base: 1, law: { code: "SC", customName: null },
  })
  assert.equal(changedLaw.status, "saved")
  assert.equal(changedLaw.revision, 2)

  const hidden = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, hidden, hidden.projectId, "Restricted versions"))
  assert(await createContract(pool, hidden, "Meridian restricted agreement"))
  await name(hidden, "Copper delivery restricted edition")
  const other = { ...scope, organisationId: randomUUID(), projectId: randomUUID(), contractId: randomUUID() }
  assert(await createOrganisation(pool, other, "Foreign version fixture"))
  assert(await createProject(pool, other, other.projectId, "Foreign versions"))
  assert(await createContract(pool, other, "Foreign agreement"))
  await name(other, "Copper delivery foreign edition")

  const selectedClient = randomUUID()
  const separateClient = randomUUID()
  const foreignClient = randomUUID()
  const separate = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, separate, separate.projectId, "Separate client project"))
  assert(await createContract(pool, separate, "Meridian separate agreement"))
  assert(await createOrganisationClient(pool, scope, selectedClient, "Meridian partner"))
  assert(await createOrganisationClient(pool, scope, separateClient, "Meridian unrelated client"))
  assert(await createOrganisationClient(pool, other, foreignClient, "Meridian foreign client"))
  assert(await linkProjectClient(pool, scope, selectedClient))
  assert(await linkProjectClient(pool, hidden, selectedClient))
  assert(await linkProjectClient(pool, separate, separateClient))
  assert(await linkProjectClient(pool, other, foreignClient))
  await name(scope, "Meridian visible snapshot")
  await name(hidden, "Meridian restricted snapshot")
  await name(separate, "Meridian separate snapshot")

  const project = workspace + "/projects/" + scope.projectId
  const history = project + "/contracts/" + scope.contractId + "/versions"
  const anchor = history + "#snapshot-" + snapshot.id
  await owner.goto(project + "/people")
  const invitee = { name: "Synthetic Version Reader", email: "version-reader@example.test", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })

  await owner.goto(workspace + "/search?project=" + scope.projectId)
  await search(owner, '"copper delivery"')
  await none(owner)
  await include(owner).check()
  const linked = results(owner).getByRole("link", { name: /Copper delivery handover/ })
  await search(owner, '"copper delivery"')
  await linked.waitFor()
  assert.equal(new URL(await linked.getAttribute("href"), origin).href, anchor)
  await linked.getByText(/Revision 1/).waitFor()
  await search(owner, '"original lantern"')
  await linked.getByText("Original lantern handover", { exact: true }).waitFor()
  await search(owner, '"superseded balsa"')
  await none(owner)

  const namedDay = snapshot.namedAt.toISOString().slice(0, 10)
  const nextDay = new Date(snapshot.namedAt.getTime() + 86_400_000).toISOString().slice(0, 10)
  const start = owner.getByLabel("From date (UTC)", { exact: true })
  const end = owner.getByLabel("To date (UTC)", { exact: true })
  await start.fill(namedDay)
  await end.fill(namedDay)
  await owner.getByLabel("Governing law", { exact: true }).selectOption("EW")
  await owner.getByLabel("Internal review status", { exact: true }).selectOption("pending")
  await owner.getByLabel("Contract tag", { exact: true }).fill("dispatch")
  await search(owner, '"copper delivery"')
  await linked.getByText(/Awaiting review/).waitFor()
  const prettyDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(snapshot.namedAt)
  await linked.getByText(new RegExp(prettyDate)).waitFor()
  await end.fill(nextDay)
  await start.fill(nextDay)
  await search(owner, '"copper delivery"')
  await none(owner)
  await start.fill("")
  await end.fill("")
  await owner.getByLabel("Governing law", { exact: true }).selectOption("SC")
  await search(owner, '"copper delivery"')
  await none(owner)
  await owner.getByLabel("Governing law", { exact: true }).selectOption("EW")
  await owner.getByLabel("Internal review status", { exact: true }).selectOption("unsubmitted")
  await search(owner, '"copper delivery"')
  await none(owner)

  const sourceStarter = owner.getByLabel("Source starter", { exact: true })
  await owner.getByLabel("Internal review status", { exact: true }).selectOption("pending")
  await sourceStarter.selectOption("msa")
  await search(owner, '"copper delivery"')
  await none(owner)
  await sourceStarter.selectOption("nda")
  await search(owner, '"copper delivery"')
  await linked.waitFor()
  await owner.getByLabel("Clause purpose", { exact: true }).selectOption("payment")
  await search(owner, '"copper delivery"')
  await none(owner)

  await owner.goto(workspace + "/search")
  await include(owner).check()
  await clientFilter(owner).selectOption(selectedClient)
  await search(owner, "meridian")
  await owner.getByRole("status").getByText("5 matches found.", { exact: true }).waitFor()
  const ownerMatches = await owner.locator(".workspace-search-results a").allTextContents()
  assert.equal(ownerMatches.length, 5)
  assert(ownerMatches.some(text => text.includes("Meridian restricted agreement")))
  assert(ownerMatches.some(text => text.includes("Meridian restricted snapshot")))
  assert(ownerMatches.some(text => text.includes("Meridian partner")))
  assert(!ownerMatches.some(text => /unrelated|separate|foreign/.test(text)))
  await owner.getByLabel("Project", { exact: true }).selectOption(scope.projectId)
  await search(owner, "meridian")
  await owner.getByRole("status").getByText("3 matches found.", { exact: true }).waitFor()
  await owner.getByLabel("From date (UTC)", { exact: true }).fill("2099-01-01")
  await search(owner, "meridian")
  await none(owner)
  await owner.getByLabel("From date (UTC)", { exact: true }).fill("")
  await search(owner, "meridian")
  await owner.getByRole("status").getByText("3 matches found.", { exact: true }).waitFor()
  assert(!new URL(owner.url()).search)

  await reader.goto(workspace + "/search")
  await include(reader).check()
  const readerClients = clientFilter(reader)
  assert.deepEqual(await readerClients.locator("option").allTextContents(), ["Any project client", "Meridian partner"])
  await readerClients.selectOption(selectedClient)
  await search(reader, "meridian")
  await reader.getByRole("status").getByText("3 matches found.", { exact: true }).waitFor()
  assert(!(await reader.locator(".workspace-search-results").innerText()).includes("restricted"))
  for (const unavailable of [separateClient, foreignClient]) {
    await readerClients.evaluate((select, id) => { select.add(new Option("Unavailable client", id)) }, unavailable)
    await readerClients.selectOption(unavailable)
    await search(reader, "meridian")
    await none(reader)
    assert.equal(await reader.locator(".workspace-search-results").count(), 0)
  }
  await readerClients.selectOption(selectedClient)
  await search(reader, '"copper delivery"')
  const readerHit = results(reader).getByRole("link", { name: /Copper delivery handover/ })
  await readerHit.waitFor()
  await reader.getByRole("status").getByText("1 match found.", { exact: true }).waitFor()
  assert.equal(await results(reader).getByRole("link").count(), 1)
  await readerHit.click()
  await reader.waitForURL(anchor)
  const cardTitle = reader.locator(`#snapshot-${snapshot.id} > .organisation-title`)
  await cardTitle.locator(":scope > strong").filter({ hasText: /^Copper delivery handover$/ }).waitFor()
  await cardTitle.getByText(/Revision 1/).waitFor()

  await reader.goto(workspace + "/search")
  await include(reader).check()
  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await reader.reload()
  await include(reader).check()
  await search(reader, '"copper delivery"')
  await none(reader)
  assert.deepEqual(await readerClients.locator("option").allTextContents(), ["Any project client"])
  const includeArchived = reader.getByRole("checkbox", { name: "Include archived projects", exact: true })
  await includeArchived.check()
  await readerClients.selectOption(selectedClient)
  await search(reader, '"copper delivery"')
  await readerHit.getByText(/Archived project/).waitFor()
  await includeArchived.uncheck()
  assert.equal(await readerClients.inputValue(), "")
  await includeArchived.check()
  await readerClients.selectOption(selectedClient)
  const archived = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, archived.version, false), "saved")
  const grant = (await listProjectAccess(pool, scope)).find(member => member.email === invitee.email)
  assert(grant)
  const projectOption = reader.getByLabel("Project", { exact: true }).locator(`option[value="${scope.projectId}"]`)
  const clientOption = readerClients.locator(`option[value="${selectedClient}"]`)
  assert.equal(await projectOption.count(), 1)
  assert.equal(await clientOption.count(), 1)
  await reader.getByRole("status").getByText("1 match found.", { exact: true }).waitFor()

  await reader.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  await readerHit.waitFor({ state: "hidden" })
  await reader.getByRole("search").waitFor({ state: "hidden" })
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  const [restored] = await Promise.all([
    reader.waitForResponse(item => item.url() === workspace + "/search" && item.request().isNavigationRequest()),
    reader.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))),
  ])
  assert.equal(restored.status(), 200)
  await reader.getByRole("search").waitFor()
  assert.equal(await projectOption.count(), 0)
  assert.equal(await clientOption.count(), 0)
  assert.equal(await readerHit.count(), 0)
  assert.equal(await reader.getByRole("status").getByText(/match found/).count(), 0)
  assert.equal((await reader.request.get(history)).status(), 404)
  await include(reader).check()
  await search(reader, '"copper delivery"')
  await none(reader)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
