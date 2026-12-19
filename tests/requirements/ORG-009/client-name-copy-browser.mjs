// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { copyClientName, listClientNameCopies, previewClientNameCopy } from "../../../src/server/client-name-copies.ts"
import { createOrganisationClient, linkProjectClient, listClientDirectory, renameOrganisationClient } from "../../../src/server/clients.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { readOrganisationTwoFactor, updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { createOrganisation, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const initialName = "Prior client name"
const clientName = "Juniper Works Ltd"
const destinationName = "Second owned company"
const button = (page, name) => page.getByRole("button", { name, exact: true })

async function changeSharing(scope, isolated) {
  const policy = await readOrganisationIsolation(pool, scope)
  assert(policy)
  assert.equal(await changeOrganisationIsolation(pool, scope, policy.version, isolated), "saved")
}

async function requireFactor(scope, required) {
  const policy = await readOrganisationTwoFactor(pool, scope)
  assert(policy)
  assert.equal((await updateOrganisationTwoFactor(pool, scope, policy.version, required))?.required, required)
}

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { actorId, organisationId: new URL(workspace).pathname.split("/")[2] }
  const destination = { actorId, organisationId: randomUUID() }
  const project = { ...scope, projectId: randomUUID() }
  const clientId = randomUUID()
  const otherClient = randomUUID()
  assert(await createOrganisation(pool, destination, destinationName))
  assert(await createProject(pool, scope, project.projectId, "Originating client project"))
  assert(await createOrganisationClient(pool, scope, clientId, initialName))
  assert(await linkProjectClient(pool, project, clientId))
  assert(await createOrganisationClient(pool, destination, otherClient, clientName))

  const directory = workspace + "/clients"
  const targetDirectory = origin + `/workspace/${destination.organisationId}/clients`
  const copyRoute = `${directory}/copy?client=${clientId}`
  const previewUrl = `${copyRoute}&destination=${destination.organisationId}`
  const destinationRows = () => listClientDirectory(pool, destination)
  async function rename(source, id, base, name) {
    assert.equal(await renameOrganisationClient(pool, source, { clientId: id, requestId: randomUUID(), base, name }), "saved")
  }
  await owner.goto(directory)
  assert.equal(await owner.getByRole("link", { name: `Copy the name of ${initialName}`, exact: true }).count(), 0)
  await changeSharing(scope, false)
  await owner.reload()
  await owner.getByRole("link", { name: `Copy the name of ${initialName}`, exact: true }).click()
  await owner.waitForURL(copyRoute)
  await owner.getByText("There is no other organisation you own with sharing enabled for this session.", { exact: true }).waitFor()
  await changeSharing(destination, false)

  await owner.reload()
  await owner.getByLabel("Destination organisation", { exact: true }).selectOption(destination.organisationId)
  await button(owner, "Preview copy").click()
  await owner.waitForURL(previewUrl)
  await owner.getByText(initialName, { exact: true }).waitFor()
  await owner.getByText(destinationName, { exact: true }).waitFor()
  await owner.getByText("This creates a separate client record with only this name.", { exact: true }).waitFor()
  assert.equal(await owner.getByText("Originating client project", { exact: true }).count(), 0)
  assert.equal((await destinationRows()).length, 1)
  await rename(scope, clientId, 1, clientName)
  await button(owner, "Copy name").click()
  await owner.getByRole("alert").getByText("The preview has changed. Open a fresh preview before copying.", { exact: true }).waitFor()
  assert.equal((await destinationRows()).length, 1)

  await owner.reload()
  await owner.getByText(clientName, { exact: true }).waitFor()
  await changeSharing(destination, true)
  await button(owner, "Copy name").click()
  await owner.getByRole("alert").getByText("This copy is unavailable. Check sharing and access in both organisations.", { exact: true }).waitFor()
  await changeSharing(destination, false)
  await button(owner, "Copy name").click()
  await owner.getByRole("alert").getByText("The preview has changed. Open a fresh preview before copying.", { exact: true }).waitFor()
  assert.equal((await destinationRows()).length, 1)

  const preview = await previewClientNameCopy(pool, scope, clientId, destination.organisationId, true)
  assert(preview)
  const initialInput = { clientId, destinationId: destination.organisationId, requestId: randomUUID(), nameVersion: preview.nameVersion,
    sourceVersion: preview.source.version, destinationVersion: preview.destination.version }
  await requireFactor(scope, false)
  await requireFactor(destination, true)
  assert.equal(await copyClientName(pool, scope, initialInput, false), "unavailable")
  await requireFactor(scope, true)
  await requireFactor(destination, false)
  assert.equal(await copyClientName(pool, scope, initialInput, false), "unavailable")
  await requireFactor(destination, true)
  assert.equal(await copyClientName(pool, scope, { ...initialInput, destinationId: scope.organisationId }, true), "unavailable")

  await owner.goto(workspace + `/projects/${project.projectId}/people`)
  const invitee = { email: "client-copy-reader@example.test", name: "Client copy reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const grant = (await listProjectAccess(pool, project)).find(person => person.email === invitee.email)
  assert(grant)
  const readerScope = { ...scope, actorId: grant.id }
  assert.equal((await reader.request.get(previewUrl)).status(), 404)
  assert.equal(await copyClientName(pool, readerScope, initialInput, true), "unavailable")
  const readerCompany = { actorId: grant.id, organisationId: randomUUID() }
  assert(await createOrganisation(pool, readerCompany, "Company owned by the invited reader"))
  await changeSharing(readerCompany, false)
  const readerCompanyPolicy = await readOrganisationIsolation(pool, readerCompany)
  const unownedDestination = { ...initialInput, destinationId: readerCompany.organisationId,
    destinationVersion: readerCompanyPolicy.version }
  assert.equal(await previewClientNameCopy(pool, scope, clientId, readerCompany.organisationId, true), null)
  assert.equal(await copyClientName(pool, scope, unownedDestination, true), "unavailable")
  assert.equal(await copyClientName(pool, readerScope, unownedDestination, true), "unavailable")
  assert.equal((await destinationRows()).length, 1)

  let racingCopy
  await withOrganisationWrite(pool, destination, async client => {
    await client.query(`
      UPDATE crossclause.organisation SET isolated = true, isolation_version = isolation_version + 1
      WHERE organisation_id = $1
    `, [destination.organisationId])
    racingCopy = copyClientName(pool, scope, { ...initialInput, requestId: randomUUID() }, true)
    let waiting = false
    for (let attempt = 0; attempt < 150 && !waiting; attempt++) {
      const { rows } = await pool.query(`
        SELECT EXISTS (SELECT FROM pg_stat_activity
          WHERE usename = current_user AND wait_event_type = 'Lock' AND query LIKE '%FOR SHARE OF organisation%') AS waiting
      `)
      waiting = rows[0].waiting
      if (!waiting) await delay(20)
    }
    assert(waiting, "The copy must wait for the pending policy change")
  })
  assert.equal(await racingCopy, "unavailable")
  assert.equal((await destinationRows()).length, 1)
  await changeSharing(destination, false)
  const targetPolicy = await readOrganisationIsolation(pool, destination)
  const input = { ...initialInput, destinationVersion: targetPolicy.version }
  const retryResults = await Promise.all([copyClientName(pool, scope, input, true), copyClientName(pool, scope, input, true)])
  assert.deepEqual(retryResults, ["saved", "saved"])
  assert.equal(await copyClientName(pool, scope, { ...input, clientId: randomUUID() }, true), "stale")
  assert.equal((await destinationRows()).length, 2)
  assert.equal((await listClientNameCopies(pool, destination)).size, 1)

  await owner.goto(previewUrl)
  await button(owner, "Copy name").click()
  await owner.waitForURL(/\/clients#client-[a-f0-9-]+$/)
  assert.equal(new URL(owner.url()).pathname, new URL(targetDirectory).pathname)
  const uiCopyId = new URL(owner.url()).hash.slice("#client-".length)
  assert.notEqual(uiCopyId, clientId)
  assert.notEqual(uiCopyId, otherClient)
  const copied = (await destinationRows()).find(record => record.id === uiCopyId)
  assert.deepEqual(copied, { id: uiCopyId, name: clientName, version: 1, history: [], projects: [] })
  const row = owner.locator(`#client-${uiCopyId}`)
  await row.getByText("No linked projects.", { exact: true }).waitFor()
  await row.getByText(/Name copied by Browser Owner/).waitFor()
  assert.equal(await row.getByText("Name change history", { exact: true }).count(), 0)
  assert.equal(await row.getByText(/Prior client name|Originating client project/).count(), 0)
  assert.equal((await listClientNameCopies(pool, destination)).size, 2)
  assert.equal((await listClientNameCopies(pool, { ...destination, actorId: grant.id })).size, 0)
  await assert.rejects(pool.query("DELETE FROM crossclause.client_name_copy"), { code: "42501" })

  const receivingProject = { ...destination, projectId: randomUUID() }
  assert(await createProject(pool, destination, receivingProject.projectId, "Receiving client project"))
  assert(await linkProjectClient(pool, receivingProject, uiCopyId))
  assert(await linkProjectClient(pool, receivingProject, otherClient))
  assert.equal((await destinationRows()).filter(record => record.projects.some(item => item.id === receivingProject.projectId)).length, 2)
  assert.deepEqual((await destinationRows()).find(record => record.id === uiCopyId).projects.map(item => item.id),
    [receivingProject.projectId])
  assert.deepEqual((await listClientDirectory(pool, scope)).find(record => record.id === clientId).projects.map(item => item.id),
    [project.projectId])
  await rename(scope, clientId, 2, "Renamed in originating company")
  await rename(destination, input.requestId, 1, "Renamed after the initial copy")
  assert.equal(await copyClientName(pool, scope, input, true), "saved")
  assert.equal((await destinationRows()).find(record => record.id === input.requestId).name, "Renamed after the initial copy")
  await rename(destination, uiCopyId, 1, "Renamed in destination company")
  assert.equal((await listClientDirectory(pool, scope)).find(record => record.id === clientId).name, "Renamed in originating company")
  assert.equal((await destinationRows()).find(record => record.id === otherClient).name, clientName)
  await changeSharing(scope, true)
  assert.equal(await copyClientName(pool, scope, input, true), "unavailable")
  assert.equal((await owner.request.get(previewUrl)).status(), 404)
  await owner.reload()
  await row.getByText("Renamed in destination company", { exact: true }).waitFor()
  await row.getByText(/Name copied by Browser Owner/).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
