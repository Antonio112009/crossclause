// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import {
  createOrganisationClient, linkProjectClient, listClientDirectory, listOrganisationClients, listProjectClientHistory,
  listProjectClientLinks, listProjectClients, renameOrganisationClient, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { changeContractDraftingBrief, createContract, readContract } from "../../../src/server/contracts.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const clientName = "Bridgeworks Fixture Ltd"

async function find(page, query) {
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill(query)
  const [response] = await Promise.all([
    page.waitForResponse(item => item.request().method() === "POST" && Boolean(item.request().headers()["next-action"])),
    button(page, "Search").click(),
  ])
  await response.finished()
  await button(page, "Search").waitFor()
}

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const [, , organisationId] = new URL(organisation).pathname.split("/")
  const scope = { organisationId, actorId }
  const projects = [
    { ...scope, projectId: randomUUID(), name: "First services project" },
    { ...scope, projectId: randomUUID(), name: "Second services project" },
  ]
  for (const project of projects) assert(await createProject(pool, scope, project.projectId, project.name))
  const projectUrl = project => organisation + "/projects/" + project.projectId

  await owner.getByRole("link", { name: "Client directory", exact: true }).click()
  const directory = owner.getByRole("region", { name: "Clients in Browser Fixture Studio", exact: true })
  await directory.getByText("No client records yet.", { exact: true }).waitFor()
  await directory.getByLabel("Client name", { exact: true }).fill(clientName)
  await button(directory, "Create client").click()
  await owner.waitForURL(/#client-[a-f0-9-]+$/)
  const clientId = new URL(owner.url()).hash.slice("#client-".length)
  assert(clientId)
  const duplicate = await createOrganisationClient(pool, scope, randomUUID(), clientName)
  assert(duplicate && duplicate.id !== clientId)
  assert.equal((await listOrganisationClients(pool, scope)).length, 2)

  const otherScope = { actorId, organisationId: randomUUID() }
  assert(await createOrganisation(pool, otherScope, "Separate company fixture"))
  const foreign = await createOrganisationClient(pool, otherScope, randomUUID(), clientName)
  assert(foreign)
  assert.equal(await linkProjectClient(pool, projects[0], foreign.id), false)

  for (const project of projects) {
    await owner.goto(projectUrl(project))
    await owner.getByRole("link", { name: "Clients", exact: true }).click()
    await owner.getByLabel("Client record", { exact: true }).selectOption(clientId)
    await button(owner, "Link client").click()
    await owner.getByRole("region", { name: "Linked clients", exact: true }).getByText(clientName, { exact: true }).waitFor()
    assert.equal(await linkProjectClient(pool, project, clientId), true)
    assert.deepEqual(await listProjectClients(pool, project), [{ id: clientId, name: clientName }])
  }

  await owner.goto(organisation + "/clients")
  const linkedClient = directory.locator(`#client-${clientId}`)
  const unlinkedDuplicate = directory.locator(`#client-${duplicate.id}`)
  const projectLinks = linkedClient.getByRole("list", { name: "Linked projects", exact: true })
  for (const project of projects) {
    const link = projectLinks.getByRole("link", { name: project.name, exact: true })
    assert.equal(new URL(await link.getAttribute("href"), organisation).href, projectUrl(project) + "/clients#client-" + clientId)
  }
  assert.equal(await projectLinks.getByRole("link").count(), 2)
  await unlinkedDuplicate.getByText("No linked projects.", { exact: true }).waitFor()

  await owner.goto(projectUrl(projects[0]) + "/people")
  const invitee = { email: "reader@example.test", name: "Scoped reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const access = await listProjectAccess(pool, projects[0])
  const readerId = access.find(person => person.email === invitee.email)?.id
  assert(readerId)
  const readerScope = { organisationId, actorId: readerId }
  assert.equal(await createOrganisationClient(pool, readerScope, randomUUID(), "Blocked client"), null)
  assert.equal(await linkProjectClient(pool, { ...projects[0], actorId: readerId }, clientId), false)
  assert.deepEqual(await listOrganisationClients(pool, readerScope), [{ id: clientId, name: clientName }])
  assert.deepEqual(await listClientDirectory(pool, readerScope), [{ id: clientId, name: clientName, version: 1, history: [],
    projects: [{ id: projects[0].projectId, name: projects[0].name, archived: false }],
  }])
  assert.equal((await reader.request.get(organisation + "/clients")).status(), 404)
  assert.equal((await reader.request.get(projectUrl(projects[1]) + "/clients")).status(), 404)

  await owner.goto(organisation + "/search")
  await find(owner, '"Bridgeworks Fixture"')
  const hits = page => page.getByRole("region", { name: "Clients", exact: true })
  await hits(owner).getByRole("link").first().waitFor()
  assert.equal(await hits(owner).getByRole("link").count(), 2)
  await owner.getByLabel("Project", { exact: true }).selectOption(projects[1].projectId)
  await find(owner, "Bridgeworks")
  assert.equal(await hits(owner).getByRole("link").count(), 1)

  await reader.goto(organisation + "/search")
  await find(reader, "Bridgeworks")
  const hit = hits(reader).getByRole("link")
  await hit.waitFor()
  assert.equal(await hit.count(), 1)
  await hit.click()
  await reader.waitForURL(projectUrl(projects[0]) + "/clients#client-" + clientId)
  await reader.getByRole("region", { name: "Linked clients", exact: true }).getByText(clientName, { exact: true }).waitFor()
  assert.equal(await reader.getByRole("heading", { name: "Link a client", exact: true }).count(), 0)

  const firstProject = projects[0]
  const firstUrl = projectUrl(firstProject) + "/clients"
  const [original] = await listProjectClientLinks(pool, firstProject)
  const [linkedEvent] = (await listProjectClientHistory(pool, firstProject, null)).events
  assert.equal(linkedEvent.operation, "linked")
  assert.equal(linkedEvent.associationId, original.associationId)
  assert.deepEqual((await listProjectClientHistory(pool, { ...firstProject, actorId: readerId }, null)).events, [])
  assert.equal(await unlinkProjectClient(pool, { ...firstProject, actorId: readerId }, clientId, randomUUID(), original.associationId), false)

  const draftScope = { ...firstProject, contractId: randomUUID() }
  assert(await createContract(pool, draftScope, "Client name kept in this contract"))
  assert.equal((await changeContractDraftingBrief(pool, draftScope, {
    requestId: randomUUID(), base: 1, brief: { otherParty: clientName },
  })).revision, 2)

  await owner.goto(firstUrl)
  await owner.getByText("Remove " + clientName + " from project", { exact: true }).click()
  await owner.getByText("Remove " + clientName + " from " + firstProject.name +
    "? The client record stays in the organisation directory.", { exact: true }).waitFor()
  await button(owner, "Remove client link").click()
  await owner.getByText("No clients linked to this project.", { exact: true }).waitFor()
  const history = owner.getByRole("region", { name: "Client link history", exact: true })
  const removed = history.getByRole("listitem").filter({ hasText: "Removed " + clientName })
  await removed.getByText(/Browser Owner/).waitFor()
  await removed.getByText("Event details", { exact: true }).click()
  await removed.getByText(original.associationId, { exact: true }).waitFor()
  const [unlinkEvent] = (await listProjectClientHistory(pool, firstProject, null)).events
  assert.equal(unlinkEvent.operation, "unlinked")
  assert.equal(unlinkEvent.actorId, actorId)
  assert.equal(await linkProjectClient(pool, firstProject, clientId, linkedEvent.requestId), true)
  assert.deepEqual(await listProjectClients(pool, firstProject), [])
  assert.deepEqual(await listProjectClients(pool, projects[1]), [{ id: clientId, name: clientName }])
  assert.equal((await readContract(pool, draftScope)).draftingBrief.otherParty, clientName)
  assert.deepEqual((await listClientDirectory(pool, scope)).find(client => client.id === clientId).projects,
    [{ id: projects[1].projectId, name: projects[1].name, archived: false }])
  await reader.goto(organisation + "/search")
  await find(reader, "Bridgeworks")
  assert.equal(await hits(reader).count(), 0)

  await owner.goto(firstUrl)
  await owner.getByLabel("Client record", { exact: true }).selectOption(clientId)
  await button(owner, "Link client").click()
  await owner.getByRole("region", { name: "Linked clients", exact: true }).getByText(clientName, { exact: true }).waitFor()
  const [replacement] = await listProjectClientLinks(pool, firstProject)
  assert.notEqual(replacement.associationId, original.associationId)
  assert.equal(await unlinkProjectClient(pool, firstProject, clientId, unlinkEvent.requestId, original.associationId), true)
  assert.equal(await unlinkProjectClient(pool, firstProject, clientId, randomUUID(), original.associationId), false)
  assert.deepEqual(await listProjectClientLinks(pool, firstProject), [replacement])
  assert.deepEqual((await listProjectClientHistory(pool, firstProject, null)).events.map(event => event.operation),
    ["linked", "unlinked", "linked"])
  await assert.rejects(pool.query("DELETE FROM crossclause.project_client"), { code: "42501" })
  await assert.rejects(pool.query("DELETE FROM crossclause.project_client_link_event"), { code: "42501" })

  const settings = await readProjectSettings(pool, projects[0])
  assert(settings)
  assert.equal(await setProjectArchived(pool, projects[0], settings.version, true), "saved")
  await owner.goto(organisation + "/clients")
  const archived = projectLinks.getByRole("listitem").filter({ hasText: projects[0].name })
  await archived.getByText(/Archived/).waitFor()
  await unlinkedDuplicate.getByText("No linked projects.", { exact: true }).waitFor()
  assert.deepEqual(await projectLinks.getByRole("link").allTextContents(), [projects[1].name, projects[0].name])
  await archived.getByRole("link", { name: projects[0].name, exact: true }).click()
  await owner.waitForURL(projectUrl(projects[0]) + "/clients#client-" + clientId)
  await owner.getByRole("region", { name: "Linked clients", exact: true }).getByText(clientName, { exact: true }).waitFor()
  assert.equal(await owner.getByRole("heading", { name: "Link a client", exact: true }).count(), 0)
  assert.equal(await owner.getByText("Remove " + clientName + " from project", { exact: true }).count(), 0)
  await owner.getByRole("region", { name: "Client link history", exact: true })
    .getByText("Removed " + clientName, { exact: true }).waitFor()
  assert.equal(await unlinkProjectClient(pool, firstProject, clientId, randomUUID(), replacement.associationId), false)

  const directoryUrl = organisation + "/clients"
  const staleTab = await ownerContext.newPage()
  await Promise.all([staleTab.goto(directoryUrl), owner.goto(directoryUrl)])
  const clientRow = page => page.locator(`#client-${clientId}`)
  const rename = async (page, name) => {
    const row = clientRow(page)
    await row.getByText("Rename client", { exact: true }).click()
    await row.getByLabel("New client name", { exact: true }).fill(name)
    await button(row, "Save name").click()
  }
  const renamed = "Riverside Fixture Ltd"
  await rename(owner, renamed)
  await clientRow(owner).getByText(renamed, { exact: true }).waitFor()
  await clientRow(owner).getByText("Name change history", { exact: true }).click()
  await clientRow(owner).getByText(new RegExp(`changed ${clientName} to ${renamed}`)).waitFor()
  assert(await clientRow(owner).locator("time").getAttribute("datetime"))
  await rename(staleTab, "Stale directory name")
  await clientRow(staleTab).getByRole("alert").getByText(/This client name changed/).waitFor()
  await staleTab.close()

  for (const project of projects) assert.deepEqual(await listProjectClients(pool, project), [{ id: clientId, name: renamed }])
  assert.deepEqual(await listOrganisationClients(pool, otherScope), [foreign])
  assert((await listOrganisationClients(pool, scope)).some(record => record.id === duplicate.id && record.name === clientName))
  assert.deepEqual(await createOrganisationClient(pool, scope, clientId, clientName), { id: clientId, name: renamed })
  await reader.goto(organisation + "/search")
  await find(reader, "Riverside")
  assert.equal(await hits(reader).count(), 0)
  await reader.getByRole("checkbox", { name: "Include archived projects", exact: true }).check()
  await find(reader, "Riverside")
  await hits(reader).getByRole("link", { name: new RegExp(renamed) }).click()
  await reader.waitForURL(projectUrl(projects[0]) + "/clients#client-" + clientId)
  await reader.getByRole("region", { name: "Linked clients", exact: true }).getByText(renamed, { exact: true }).waitFor()
  assert.deepEqual((await listClientDirectory(pool, readerScope))[0].history, [])

  const update = { clientId, requestId: randomUUID(), base: 2, name: "Final client name" }
  assert.equal(await renameOrganisationClient(pool, readerScope, update), "unavailable")
  assert.equal(await renameOrganisationClient(pool, otherScope, update), "unavailable")
  assert.equal(await renameOrganisationClient(pool, scope, { ...update, name: renamed }), "saved")
  const differentRequest = { ...update, requestId: randomUUID(), name: "Competing client name" }
  const outcomes = await Promise.all([renameOrganisationClient(pool, scope, update), renameOrganisationClient(pool, scope, differentRequest)])
  assert.deepEqual(outcomes.toSorted(), ["conflict", "saved"])
  const winner = outcomes[0] === "saved" ? update : differentRequest
  assert.equal(await renameOrganisationClient(pool, scope, winner), "saved")
  assert.equal(await renameOrganisationClient(pool, scope, { ...winner, name: "Changed request payload" }), "conflict")
  const updated = (await listClientDirectory(pool, scope)).find(record => record.id === clientId)
  assert.deepEqual(updated.history.map(({ version, previousName, name }) => ({ version, previousName, name })), [
    { version: 3, previousName: renamed, name: winner.name },
    { version: 2, previousName: clientName, name: renamed },
  ])
  assert(updated.history.every(change => change.actorName && Number.isFinite(Date.parse(change.changedAt))))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
