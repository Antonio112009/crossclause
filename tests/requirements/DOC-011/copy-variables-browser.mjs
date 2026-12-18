// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, listContracts, readContract, saveContract, snapshotCopyId } from "../../../src/server/contracts.ts"
import { linkSnapshotSchedule, listSchedulesOmittedFromCopy, readSnapshotScheduleRegister } from "../../../src/server/snapshot-schedules.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { references } from "../../../src/lib/contract.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Copy fixture project"))
  const destination = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, destination, destination.projectId, "Destination project fixture"))
  const archived = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, archived, archived.projectId, "Archived copy project fixture"))
  const archiveSettings = await readProjectSettings(pool, archived)
  assert.equal(await setProjectArchived(pool, archived, archiveSettings.version, true), "saved")
  const foreign = { ...scope, organisationId: randomUUID(), projectId: randomUUID() }
  assert(await createOrganisation(pool, foreign, "Another synthetic copy organisation"))
  assert(await createProject(pool, foreign, foreign.projectId, "Foreign copy project fixture"))
  assert(await createContract(pool, scope, "Synthetic copy agreement", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const [first, second] = draft.order
  const field = { id: randomUUID(), name: "Delivery contact", value: "Sample Duty Officer" }
  const literal = "Literal Sample Duty Officer still applies."
  draft.clauses[first].content[0].content = [
    { type: "textVariable", attrs: { ...field } }, { type: "text", text: " " + literal + " " },
    { type: "reference", attrs: { target: second } },
  ]
  draft.clauses[second].content[0].content = [{ type: "textVariable", attrs: { ...field } }]
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(saved.status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Reusable version" })
  assert(snapshot)

  const schedule = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, schedule, "Synthetic delivery schedule"))
  const pinnedSchedule = await nameContractSnapshot(pool, schedule, { id: randomUUID(), revision: 1, name: "Delivery dates" })
  assert(pinnedSchedule)
  const unlinked = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Unlinked snapshot" })
  assert(unlinked)
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: snapshot.id }, randomUUID(), `${schedule.contractId}:${pinnedSchedule.id}`))

  const current = structuredClone(draft)
  for (const id of [first, second]) current.clauses[id].content[0].content[0].attrs.value = "Later Contact"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: current })).status, "saved")
  const invalid = randomUUID()
  assert.equal(await duplicateContractSnapshot(pool, scope, {
    snapshotId: snapshot.id, copyId: invalid, title: "Unknown field copy", variables: new Map([[randomUUID(), "No field"]]),
  }), null)
  assert.equal(await readContract(pool, { ...scope, contractId: invalid }), null)

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const review = contract + "/versions?copy=" + snapshot.id
  const destinationField = browserPage => browserPage.getByLabel("Destination project", { exact: true })
  const colleaguePage = await browser.newPage()
  colleaguePage.setDefaultTimeout(7500)
  await page.goto(project + "/people")
  const invitee = { email: "source-editor@example.test", name: "Synthetic copy editor", role: "editor", password }
  await registerColleague(page, colleaguePage, invitee)
  await enrolFirstSession(colleaguePage, { origin, ...invitee })
  await colleaguePage.goto(review)
  await destinationField(colleaguePage).waitFor()
  assert.deepEqual(await destinationField(colleaguePage).locator("option").allTextContents(), ["Copy fixture project"])
  const colleague = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  assert(colleague)
  const blockedRequest = { snapshotId: snapshot.id, copyId: randomUUID(), title: "Unavailable destination copy" }
  assert.equal(await duplicateContractSnapshot(pool, { ...scope, actorId: colleague.id }, {
    ...blockedRequest, destinationProjectId: destination.projectId,
  }), null)
  assert.equal(await duplicateContractSnapshot(pool, scope, {
    ...blockedRequest, destinationProjectId: foreign.projectId,
  }), null)

  await page.goto(contract + "/versions")
  const quickCopy = page.locator("#snapshot-" + snapshot.id)
  const omittedLabel = "Schedules left out of the copy"
  const omittedLine = "Synthetic delivery schedule · Delivery dates · Revision 1"
  await quickCopy.getByText("Create a draft from this snapshot", { exact: true }).click()
  await quickCopy.getByRole("region", { name: omittedLabel }).getByText(omittedLine, { exact: true }).waitFor()
  const otherSnapshot = page.locator("#snapshot-" + unlinked.id)
  await otherSnapshot.getByText("Create a draft from this snapshot", { exact: true }).click()
  assert.equal(await otherSnapshot.getByRole("region", { name: omittedLabel }).count(), 0)
  await quickCopy.getByRole("link", { name: "Review text variables before copying", exact: true }).click()
  await page.getByRole("heading", { name: "Create a copy", exact: true }).waitFor()
  await page.getByRole("region", { name: omittedLabel }).getByText(omittedLine, { exact: true }).waitFor()
  const picker = destinationField(page)
  assert.equal(await picker.inputValue(), scope.projectId)
  assert.deepEqual(await picker.locator("option").allTextContents(), ["Copy fixture project", "Destination project fixture"])
  await picker.selectOption(destination.projectId)
  const input = page.getByLabel(field.name, { exact: true })
  assert.equal(await input.inputValue(), field.value)
  await page.getByLabel("New draft title", { exact: true }).fill("Independent field copy")
  const replacement = "Synthetic Replacement Contact"
  await input.fill(replacement)
  const request = page.locator('input[name="copyRequestId"]')
  const requestId = await request.inputValue()
  const destinationSettings = await readProjectSettings(pool, destination)
  assert.equal(await setProjectArchived(pool, destination, destinationSettings.version, true), "saved")
  await button(page, "Create copy").click()
  await page.getByRole("alert").getByText("Could not create the copy. Check access to both projects and try again.", { exact: true }).waitFor()
  assert.equal(await input.inputValue(), replacement)
  assert.equal(await picker.inputValue(), destination.projectId)
  assert.deepEqual(await listContracts(pool, destination), [])
  await picker.locator("option:checked").filter({ hasText: /^Selected project unavailable$/ }).waitFor({ state: "attached" })
  assert(await button(page, "Create copy").isDisabled())

  const restoredDestination = await readProjectSettings(pool, destination)
  assert.equal(await setProjectArchived(pool, destination, restoredDestination.version, false), "saved")
  await button(page, "Refresh projects").click()
  await picker.locator("option:checked").filter({ hasText: /^Destination project fixture$/ }).waitFor({ state: "attached" })
  assert.equal(await request.inputValue(), requestId)
  assert.equal(await input.inputValue(), replacement)
  await button(page, "Create copy").click()
  await page.waitForURL(url => url.pathname.startsWith(`/workspace/${scope.organisationId}/projects/${destination.projectId}/contracts/`))
  const copyId = new URL(page.url()).pathname.split("/").at(-1)
  assert.equal(copyId, snapshotCopyId(requestId, destination.projectId))
  assert.notEqual(copyId, scope.contractId)
  assert.equal(await readContract(pool, { ...scope, contractId: copyId }), null)
  const copyScope = { ...destination, contractId: copyId }
  const copy = await readContract(pool, copyScope)
  assert.equal(copy.title, "Independent field copy")
  assert.equal(copy.revision, 1)
  const copiedSnapshot = await nameContractSnapshot(pool, copyScope, { id: randomUUID(), revision: 1, name: "Copy baseline" })
  assert(copiedSnapshot)
  assert.equal((await readSnapshotScheduleRegister(pool, { ...copyScope, snapshotId: copiedSnapshot.id })).links.length, 0)
  const originalSchedules = await listSchedulesOmittedFromCopy(pool, scope, [snapshot.id, unlinked.id])
  assert.deepEqual(originalSchedules.get(snapshot.id).map(item => item.snapshotId), [pinnedSchedule.id])
  assert.equal(originalSchedules.has(unlinked.id), false)
  assert.deepEqual(copy.governingLaw, initial.governingLaw)
  assert(copy.draft.order.every(id => !draft.order.includes(id)))
  assert.deepEqual(draftTextVariables(copy.draft).get(field.id), { ...field, value: replacement })
  const [newFirst, newSecond] = copy.draft.order
  assert.deepEqual(references(copy.draft.clauses[newFirst]), [newSecond])
  assert.equal(copy.draft.clauses[newFirst].content[0].content[1].text.trim(), literal)
  assert.deepEqual(draftTextVariables((await readContract(pool, scope, 2)).draft).get(field.id), field)
  assert.equal(draftTextVariables((await readContract(pool, scope)).draft).get(field.id).value, "Later Contact")
  await page.getByTestId("canvas").getByText(replacement, { exact: true }).first().waitFor()
  assert.equal(await page.getByTestId("canvas").getByText(replacement, { exact: true }).count(), 2)

  const repeated = { snapshotId: snapshot.id, copyId: randomUUID(), title: "Retry-safe project copy", destinationProjectId: destination.projectId }
  const [submitted, retried] = await Promise.all([
    duplicateContractSnapshot(pool, scope, repeated), duplicateContractSnapshot(pool, scope, repeated),
  ])
  assert.equal(submitted?.id, repeated.copyId)
  assert.deepEqual(submitted, retried)
  assert.equal((await listContracts(pool, destination)).filter(contract => contract.id === repeated.copyId).length, 1)

  await page.goto(contract + "/versions")
  await quickCopy.getByText("Create a draft from this snapshot", { exact: true }).click()
  await quickCopy.getByLabel("New draft title", { exact: true }).fill("Quick copy in the source project")
  await button(quickCopy, "Create copy").click()
  await page.waitForURL(url => url.pathname === new URL(project).pathname + "/contracts/" + url.pathname.split("/").at(-1) && url.href !== contract)
  const localCopy = await readContract(pool, { ...scope, contractId: new URL(page.url()).pathname.split("/").at(-1) })
  assert.equal(localCopy?.title, "Quick copy in the source project")
  assert.equal(localCopy?.revision, 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
