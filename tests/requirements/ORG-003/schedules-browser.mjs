// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { linkSnapshotSchedule, readSnapshotScheduleRegister, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })

async function createNamedSnapshot(scope, title, name, wording) {
  assert(await createContract(pool, scope, title))
  const { draft } = await readContract(pool, scope)
  const active = draft.clauses[draft.order[0]]
  active.content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).revision, 2)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), name, revision: 2 })
  assert(snapshot)
  return { ...scope, snapshotId: snapshot.id, draft }
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const org = owner.url()
  const organisationId = new URL(org).pathname.split("/")[2]
  const project = { organisationId, actorId, projectId: randomUUID() }
  assert(await createProject(pool, project, project.projectId, "Synthetic schedule project"))
  const home = `${org}/projects/${project.projectId}`
  const agreement = await createNamedSnapshot({ ...project, contractId: randomUUID() }, "Synthetic master agreement",
    "Agreed wording", "The contract uses an agreed delivery schedule.")
  const schedule = await createNamedSnapshot({ ...project, contractId: randomUUID() }, "Synthetic delivery terms",
    "Original dates", "Keep the original delivery dates.")
  const otherOrg = { organisationId: randomUUID(), actorId, projectId: randomUUID() }
  assert(await createOrganisation(pool, otherOrg, "Synthetic separate provider"))
  assert(await createProject(pool, otherOrg, otherOrg.projectId, "Unrelated project"))
  const outsider = await createNamedSnapshot({ ...otherOrg, contractId: randomUUID() }, "Unrelated schedule title",
    "Separate dates", "Unrelated company data.")
  const otherProject = { organisationId, actorId, projectId: randomUUID() }
  assert(await createProject(pool, otherProject, otherProject.projectId, "Second project in original company"))
  const wrongProject = await createNamedSnapshot({ ...otherProject, contractId: randomUUID() }, "Different project schedule",
    "Other dates", "Outside the project's schedule register.")
  for (const inaccessible of [outsider, wrongProject, agreement]) {
    assert.equal(await linkSnapshotSchedule(pool, agreement, randomUUID(), `${inaccessible.contractId}:${inaccessible.snapshotId}`), false)
  }
  const agreementVersions = home + `/contracts/${agreement.contractId}/versions`
  await owner.goto(agreementVersions)
  await owner.getByRole("link", { name: "Schedules for snapshot Agreed wording", exact: true }).click()
  await owner.getByRole("heading", { name: "Linked schedules", exact: true }).waitFor()
  const register = owner.url()
  const picker = owner.getByLabel("Schedule snapshot", { exact: true })
  assert.equal(await picker.locator("option").count(), 2)
  const choice = `${schedule.contractId}:${schedule.snapshotId}`
  await picker.selectOption(choice)
  await button(owner, "Link schedule").click()
  const savedLink = owner.getByRole("link", { name: "Open Synthetic delivery terms, revision 2", exact: true })
  await savedLink.waitFor()
  assert.equal(await linkSnapshotSchedule(pool, agreement, randomUUID(), choice), true)
  const initialLinks = (await readSnapshotScheduleRegister(pool, agreement)).links
  assert.equal(initialLinks.length, 1)

  const newer = structuredClone(schedule.draft)
  newer.clauses[newer.order[0]].content[0].content[0].text = "Working revision now changes the delivery dates."
  assert.equal(await owner.getByText("Newer working revision 3", { exact: true }).count(), 0)
  assert.equal((await saveContract(pool, schedule, { base: 2, requestId: randomUUID(), draft: newer })).revision, 3)
  await owner.reload()
  await owner.getByRole("region", { name: "Schedules for this snapshot", exact: true })
    .getByText("Newer working revision 3", { exact: true }).waitFor()
  assert.equal(new URL(await savedLink.getAttribute("href"), origin).href,
    `${home}/contracts/${schedule.contractId}?revision=2`)
  await savedLink.click()
  await owner.waitForURL(home + `/contracts/${schedule.contractId}?revision=2`)
  await owner.getByTestId("canvas").getByText("Keep the original delivery dates.", { exact: true }).waitFor()
  const scheduleRegister = `${home}/contracts/${schedule.contractId}/versions/${schedule.snapshotId}/schedules`
  const usage = page => page.getByRole("region", { name: "Agreements using this snapshot", exact: true })
  const agreementLink = page => usage(page).getByRole("link", { name: "Open Synthetic master agreement, revision 2", exact: true })
  await owner.goto(scheduleRegister)
  await agreementLink(owner).waitFor()
  assert.equal(new URL(await agreementLink(owner).getAttribute("href"), origin).href,
    `${home}/contracts/${agreement.contractId}?revision=2`)
  await usage(owner).getByText("Agreed wording · Revision 2", { exact: true }).waitFor()
  assert.equal(await usage(owner).getByText("Newer working revision 3", { exact: true }).count(), 0)
  const successor = structuredClone(agreement.draft)
  successor.clauses[successor.order[0]].content[0].content[0].text = "Working revision considers different delivery terms."
  assert.equal((await saveContract(pool, agreement, { base: 2, requestId: randomUUID(), draft: successor })).revision, 3)
  await owner.reload()
  await usage(owner).getByText("Newer working revision 3", { exact: true }).waitFor()
  assert.equal(new URL(await agreementLink(owner).getAttribute("href"), origin).href,
    `${home}/contracts/${agreement.contractId}?revision=2`)
  const newerSnapshot = await nameContractSnapshot(pool, schedule, { id: randomUUID(), name: "Changed dates", revision: 3 })
  assert(newerSnapshot)
  await owner.goto(scheduleRegister.replace(schedule.snapshotId, newerSnapshot.id))
  await usage(owner).getByText("No agreements link to this snapshot.", { exact: true }).waitFor()

  await owner.goto(home + "/people")
  const invited = { email: "schedule-reader@example.test", name: "Synthetic schedule reader", role: "reader", password }
  await registerColleague(owner, reader, invited)
  await enrolFirstSession(reader, { origin, ...invited })
  await reader.goto(register)
  await reader.getByRole("link", { name: "Open Synthetic delivery terms, revision 2", exact: true }).waitFor()
  assert.equal(await button(reader, "Remove schedule").count(), 0)
  assert.equal(await reader.getByLabel("Schedule snapshot", { exact: true }).count(), 0)
  await reader.goto(scheduleRegister)
  await agreementLink(reader).waitFor()
  await usage(reader).getByText("Newer working revision 3", { exact: true }).waitFor()
  const blocked = await readSnapshotScheduleRegister(pool, { ...agreement, actorId: randomUUID() })
  assert.equal(blocked, null)
  assert.equal((await reader.request.get(register.replace(organisationId, otherOrg.organisationId))).status(), 404)

  const firstLink = initialLinks[0].linkId
  const history = () => withOrganisationRead(pool, agreement, async client => {
    const { rows } = await client.query(`
      SELECT linked_by AS "linkedBy", linked_at AS "linkedAt", removed_by AS "removedBy", removed_at AS "removedAt"
      FROM crossclause.snapshot_schedule_link
      WHERE (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, link_id) = ($1, $2, $3, $4, $5)
    `, [organisationId, project.projectId, agreement.contractId, agreement.snapshotId, firstLink])
    return rows[0]
  })
  const createdLink = await history()
  assert.equal(createdLink.linkedBy, actorId)
  assert(createdLink.linkedAt instanceof Date)
  assert.equal(createdLink.removedAt, null)
  const access = await listProjectAccess(pool, project)
  const readerId = access.find(person => person.email === invited.email)?.id
  assert(readerId)
  const readerScope = { ...agreement, actorId: readerId }
  assert.equal(await linkSnapshotSchedule(pool, readerScope, randomUUID(), choice), false)
  assert.equal(await unlinkSnapshotSchedule(pool, readerScope, firstLink), false)
  assert.equal(await setProjectArchived(pool, project, 1, true), "saved")
  await owner.goto(register)
  await savedLink.waitFor()
  assert.equal(await button(owner, "Remove schedule").count(), 0)
  await reader.reload()
  await agreementLink(reader).waitFor()
  assert.equal(await unlinkSnapshotSchedule(pool, agreement, firstLink), false)
  assert.equal(await setProjectArchived(pool, project, 2, false), "saved")
  await owner.reload()
  await button(owner, "Remove schedule").click()
  await owner.getByText("No schedules linked to this snapshot.", { exact: true }).waitFor()
  const removedLink = await history()
  assert.equal(removedLink.linkedBy, createdLink.linkedBy)
  assert.deepEqual(removedLink.linkedAt, createdLink.linkedAt)
  assert.equal(removedLink.removedBy, actorId)
  assert(removedLink.removedAt instanceof Date && removedLink.removedAt >= createdLink.linkedAt)
  await reader.reload()
  await usage(reader).getByText("No agreements link to this snapshot.", { exact: true }).waitFor()
  assert.equal(await unlinkSnapshotSchedule(pool, agreement, firstLink), true)
  await picker.selectOption(choice)
  await button(owner, "Link schedule").click()
  await savedLink.waitFor()
  assert.equal(await unlinkSnapshotSchedule(pool, agreement, firstLink), true)
  const currentLinks = (await readSnapshotScheduleRegister(pool, agreement)).links
  assert.equal(currentLinks.length, 1)
  assert.notEqual(currentLinks[0].linkId, firstLink)
  assert.deepEqual(await history(), removedLink)
  await reader.reload()
  await agreementLink(reader).waitFor()

  const appendix = await createNamedSnapshot({ ...project, contractId: randomUUID() }, "Synthetic annex",
    "Agreed annex", "The original annex supplies the delivery exceptions.")
  const appendixKey = `${appendix.contractId}:${appendix.snapshotId}`
  assert(await linkSnapshotSchedule(pool, schedule, randomUUID(), appendixKey))
  assert(await linkSnapshotSchedule(pool, appendix, randomUUID(), `${agreement.contractId}:${agreement.snapshotId}`))
  const appendixRegister = `${home}/contracts/${appendix.contractId}/versions/${appendix.snapshotId}/schedules`
  const indirectSchedules = owner.getByRole("region", { name: "Indirect schedules", exact: true })
  await owner.goto(register)
  const indirectAnnex = indirectSchedules.getByRole("link", { name: "Open Synthetic annex, revision 2", exact: true })
  await indirectAnnex.waitFor()
  await indirectSchedules.getByText("Via Synthetic delivery terms · Original dates · Revision 2", { exact: true }).waitFor()
  assert.equal(await indirectSchedules.getByRole("link").count(), 1)
  assert.equal(new URL(await indirectAnnex.getAttribute("href"), origin).href,
    `${home}/contracts/${appendix.contractId}?revision=2`)
  const indirectAgreements = reader.getByRole("region", { name: "Indirect agreements", exact: true })
  await reader.goto(appendixRegister)
  const indirectAgreement = indirectAgreements.getByRole("link", { name: "Open Synthetic master agreement, revision 2", exact: true })
  await indirectAgreement.waitFor()
  assert.equal(await indirectAgreements.getByRole("link").count(), 1)
  assert.equal(new URL(await indirectAgreement.getAttribute("href"), origin).href,
    `${home}/contracts/${agreement.contractId}?revision=2`)
  assert.equal((await reader.request.get(appendixRegister.replace(organisationId, otherOrg.organisationId))).status(), 404)

  assert(await linkSnapshotSchedule(pool, agreement, randomUUID(), appendixKey))
  await owner.reload()
  assert.equal(await indirectSchedules.count(), 0)
  const directAnnex = owner.getByRole("region", { name: "Schedules for this snapshot", exact: true })
    .getByRole("link", { name: "Open Synthetic annex, revision 2", exact: true })
  await directAnnex.waitFor()
  const directLink = (await readSnapshotScheduleRegister(pool, agreement)).links.find(link => link.contractId === appendix.contractId)
  assert(directLink)
  assert(await unlinkSnapshotSchedule(pool, agreement, directLink.linkId))
  const nestedLink = (await readSnapshotScheduleRegister(pool, schedule)).links.find(link => link.contractId === appendix.contractId)
  assert(nestedLink)
  assert.equal(await setProjectArchived(pool, project, 3, true), "saved")
  await owner.reload()
  await indirectAnnex.waitFor()
  await reader.reload()
  await indirectAgreement.waitFor()
  assert.equal(await setProjectArchived(pool, project, 4, false), "saved")
  assert(await unlinkSnapshotSchedule(pool, schedule, nestedLink.linkId))
  await owner.reload()
  await savedLink.waitFor()
  assert.equal(await indirectSchedules.count(), 0)
  await reader.reload()
  assert.equal(await indirectAgreements.count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
