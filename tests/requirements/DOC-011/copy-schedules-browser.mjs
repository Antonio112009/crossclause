// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listContractSnapshots, nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, readContract, saveContract, snapshotCopyId } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listCopyScheduleCandidates, linkSnapshotSchedule, readSnapshotScheduleRegister, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const target = entry => `${entry.contractId}:${entry.snapshotId}`

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const studio = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const source = { ...studio, projectId: randomUUID() }
  const destination = { ...studio, projectId: randomUUID() }
  assert(await createProject(pool, source, source.projectId, "Original schedules project"))
  assert(await createProject(pool, destination, destination.projectId, "Replacement schedules project"))

  const createSnapshot = async (project, title, name) => {
    const scope = { ...project, contractId: randomUUID(), snapshotId: randomUUID() }
    assert(await createContract(pool, scope, title))
    assert(await nameContractSnapshot(pool, scope, { id: scope.snapshotId, revision: 1, name }))
    return scope
  }
  const agreement = await createSnapshot(source, "Original agreement", "Original terms")
  const original = await createSnapshot(source, "Original timetable", "Agreed dates")
  const selected = await createSnapshot(destination, "Replacement timetable", "Replacement dates")
  const other = await createSnapshot(destination, "Unselected schedule", "Other dates")
  const originalLink = randomUUID()
  assert(await linkSnapshotSchedule(pool, agreement, originalLink, target(original)))

  const invalidCopy = { ...destination, contractId: randomUUID() }
  await assert.rejects(duplicateContractSnapshot(pool, agreement, { snapshotId: agreement.snapshotId, copyId: invalidCopy.contractId,
    title: "Unavailable selection", destinationProjectId: destination.projectId, schedules: [target(selected), target(original)] }),
  /selected schedule snapshot is unavailable/)
  assert.equal(await readContract(pool, invalidCopy), null)
  assert.deepEqual(await listContractSnapshots(pool, invalidCopy), [])

  const sourceProject = organisation + "/projects/" + source.projectId
  const document = sourceProject + "/contracts/" + agreement.contractId
  const colleague = { email: "schedule-copy-editor@example.test", name: "Synthetic source editor", role: "editor", password }
  await owner.goto(sourceProject + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const granted = (await listProjectAccess(pool, source)).find(person => person.email === colleague.email)
  assert(granted)
  assert.equal(await listCopyScheduleCandidates(pool, { ...agreement, actorId: granted.id }, destination.projectId), null)
  assert.equal(await duplicateContractSnapshot(pool, { ...agreement, actorId: granted.id }, { snapshotId: agreement.snapshotId,
    copyId: randomUUID(), title: "Denied destination", destinationProjectId: destination.projectId, schedules: [target(selected)] }), null)

  await owner.goto(document + "/versions?copy=" + agreement.snapshotId)
  await owner.getByRole("heading", { name: "Create a copy", exact: true }).waitFor()
  const picker = owner.getByRole("group", { name: "Schedules for the new copy", exact: true })
  const projectField = owner.getByLabel("Destination project", { exact: true })
  const originalChoice = picker.getByRole("checkbox", { name: "Original timetable · Agreed dates · Revision 1", exact: true })
  const replacementChoice = picker.getByRole("checkbox", { name: "Replacement timetable · Replacement dates · Revision 1", exact: true })
  await button(picker, "Load available schedules").click()
  await originalChoice.check()
  await projectField.selectOption(destination.projectId)
  assert.equal(await originalChoice.count(), 0)
  await button(picker, "Load available schedules").click()
  await replacementChoice.check()
  assert.equal(await picker.getByRole("checkbox", { name: "Unselected schedule · Other dates · Revision 1", exact: true }).isChecked(), false)
  const title = "Independent replacement copy"
  await owner.getByLabel("New draft title", { exact: true }).fill(title)
  const request = await owner.locator('input[name="copyRequestId"]').inputValue()
  const copyId = snapshotCopyId(request, destination.projectId)

  const oldSchedule = await readContract(pool, selected, 1)
  const initialClause = oldSchedule.draft.order[0]
  oldSchedule.draft.clauses[initialClause].content[0].content = [{ type: "text", text: "Later timetable wording." }]
  const later = await saveContract(pool, selected, { requestId: randomUUID(), base: 1, draft: oldSchedule.draft })
  assert.equal(later.revision, 2)
  const copy = organisation + "/projects/" + destination.projectId + "/contracts/" + copyId
  await button(owner, "Create copy").click()
  await owner.waitForURL(copy)
  const copyScope = { ...destination, contractId: copyId }
  assert.equal((await readContract(pool, copyScope)).revision, 1)
  const [created] = await listContractSnapshots(pool, copyScope)
  assert.deepEqual([created.revision, created.name], [1, "Copy with schedules"])
  const createdScope = { ...copyScope, snapshotId: created.id }
  const initial = await readSnapshotScheduleRegister(pool, createdScope)
  assert.deepEqual(initial.links.map(item => [target(item), item.revision, item.headRevision]), [[target(selected), 1, 2]])

  await owner.goto(copy + "/versions")
  await owner.getByRole("link", { name: "Schedules for snapshot Copy with schedules", exact: true }).click()
  const linked = owner.getByRole("region", { name: "Schedules for this snapshot", exact: true })
  await linked.getByRole("link", { name: "Open Replacement timetable, revision 1", exact: true }).click()
  await owner.waitForURL(organisation + `/projects/${destination.projectId}/contracts/${selected.contractId}?revision=1`)
  assert.equal(await owner.getByText("Later timetable wording.", { exact: true }).count(), 0)
  assert.deepEqual((await readSnapshotScheduleRegister(pool, agreement)).links.map(item => item.linkId), [originalLink])

  const replay = { snapshotId: agreement.snapshotId, copyId, title, destinationProjectId: destination.projectId, schedules: [target(selected)] }
  assert.equal((await duplicateContractSnapshot(pool, agreement, replay)).id, copyId)
  assert.equal((await listContractSnapshots(pool, copyScope)).length, 1)
  assert(await unlinkSnapshotSchedule(pool, createdScope, initial.links[0].linkId))
  assert.equal((await duplicateContractSnapshot(pool, agreement, replay)).id, copyId)
  assert.deepEqual((await readSnapshotScheduleRegister(pool, createdScope)).links, [])
  assert.equal(await duplicateContractSnapshot(pool, agreement, { ...replay, schedules: [target(other)] }), null)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
