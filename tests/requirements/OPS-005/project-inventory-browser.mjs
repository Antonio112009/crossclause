// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { PNG } from "pngjs"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck } from "../../../src/server/integrity-runs.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { saveProjectHold } from "../../../src/server/project-holds.ts"
import { saveProjectRetention } from "../../../src/server/project-retention.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject, readProjectDeletionReview, requestArchivedProjectDeletion } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
const adminFixture = new URL(fixture.href)
adminFixture.username = "postgres"
adminFixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminFixture.href })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const projectId = randomUUID()
  const otherProjectId = randomUUID()
  const projectScope = { organisationId, projectId, actorId }
  const project = `${organisation}/projects/${projectId}`
  const settings = `${project}/settings`
  const deletionReview = settings + "/deletion-review"
  assert(await createProject(pool, projectScope, projectId, "Fictional retention project"))
  assert(await createProject(pool, projectScope, otherProjectId, "Separate inventory project"))
  assert(await createContract(pool, { ...projectScope, projectId: otherProjectId, contractId: randomUUID() }, "Other contract"))
  const summary = owner.getByRole("region", { name: "Data held in this project", exact: true })
  const expectCounts = async counts => {
    await summary.waitFor()
    assert.deepEqual(await summary.locator("dt").allTextContents(), [
      "Contracts", "Saved revisions", "Named snapshots", "Internal notes", "Stored integrity runs",
    ])
    assert.deepEqual(await summary.locator("dd").allTextContents(), counts)
  }
  const projectData = owner.getByRole("region", { name: "Project data", exact: true })
  const sharedData = owner.getByRole("region", { name: "Shared organisation records", exact: true })
  async function expectReviewCounts(projectCounts, sharedCounts) {
    await owner.getByRole("heading", { name: "Review project deletion", exact: true }).waitFor()
    assert.deepEqual(await projectData.locator("dd").allTextContents(), projectCounts)
    assert.deepEqual(await sharedData.locator("dd").allTextContents(), sharedCounts)
  }

  await owner.goto(settings)
  await expectCounts(["0", "0", "0", "0", "0"])
  await owner.getByRole("link", { name: "Review project deletion", exact: true }).click()
  await expectReviewCounts(Array(8).fill("0"), Array(3).fill("0"))
  const notAProject = await owner.request.get(`${organisation}/projects/${randomUUID()}/settings/deletion-review`)
  assert.equal(notAProject.status(), 404)

  const template = await createProjectTemplate(pool, projectScope, randomUUID(), {
    name: "Inventory fixture template", purpose: "", headings: ["Services", "Payment"],
  })
  assert(template)
  const contractId = randomUUID()
  const scope = { ...projectScope, contractId }
  assert(await createContractFromProjectTemplate(pool, scope, "Synthetic inventory agreement", {
    id: template.id, version: template.version,
  }, null))
  const { draft } = await readContract(pool, scope)
  const clause = draft.order[0]
  draft.clauses[clause].content[0].content = [{ type: "text", text: "Fictional retained terms." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  const png = new PNG({ width: 16, height: 8 })
  png.data.fill(255)
  const logo = new File([PNG.sync.write(png)], "inventory-logo.png", { type: "image/png" })
  const letterheadId = randomUUID()
  assert.equal(await saveLetterhead(pool, scope, {
    id: letterheadId, base: 0, requestId: randomUUID(), details: { ...plainLetterhead, name: "Inventory letterhead" }, logo,
  }), "saved")
  assert.equal((await changeContractLetterhead(pool, scope, {
    base: 2, requestId: randomUUID(), selection: { id: letterheadId, version: 1 },
  })).revision, 3)
  draft.clauses[clause].content[0].content = [{ type: "text", text: "Updated fictional terms." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft })).revision, 4)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Inventory fixture" })
  assert(snapshot)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 4, clause, reason: "note", body: "Fictional note." }))
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, randomUUID(), integrityCheck.clauses))
  const client = await createOrganisationClient(pool, scope, randomUUID(), "Shared fixture client")
  assert(client)
  assert(await linkProjectClient(pool, projectScope, client.id))
  assert(await linkProjectClient(pool, { ...projectScope, projectId: otherProjectId }, client.id))
  const word = await owner.request.get(`${project}/contracts/${contractId}/versions/${snapshot.id}/print/word`)
  assert.equal(word.status(), 200)
  assert.match(word.headers()["content-disposition"], /attachment/)
  await owner.goto(`${project}/people`)
  const invitee = { email: "editor@example.test", name: "Inventory Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const [grant] = await listProjectAccess(pool, projectScope)
  const editorScope = { ...projectScope, actorId: grant.id }
  assert.equal((await editor.request.get(`${project}/contracts/${contractId}`)).status(), 200)
  assert.equal((await editor.request.get(settings)).status(), 404)
  assert.equal((await editor.request.get(deletionReview)).status(), 404)

  await owner.goto(settings)
  const savedCounts = ["1", "4", "1", "1", "1"]
  const projectCounts = [...savedCounts, String(draft.order.length), "1", "1"]
  const sharedCounts = ["1", "1", "1"]
  await expectCounts(savedCounts)
  await owner.getByRole("link", { name: "Review project deletion", exact: true }).click()
  await expectReviewCounts(projectCounts, sharedCounts)
  await owner.getByText("Active project", { exact: true }).waitFor()
  await owner.getByText("No active preservation hold", { exact: true }).waitFor()
  assert.deepEqual(await projectData.locator("dt").allTextContents(), [
    "Contracts", "Saved revisions", "Named snapshots", "Internal notes", "Stored integrity runs",
    "Indexed current clauses", "Export audit events", "Project template versions in use",
  ])
  assert.deepEqual(await sharedData.locator("dt").allTextContents(), ["Linked client records", "Pinned letterhead versions", "Pinned logo assets"])
  const pending = owner.getByRole("region", { name: "Separate checks", exact: true })
  await pending.getByText(/when the last affected backup expires/).waitFor()
  assert.equal(await pending.locator("dd").count(), 0)
  assert.equal(await owner.getByRole("button", { name: /delete/i }).count(), 0)
  assert.equal(await owner.getByText("Shared fixture client", { exact: true }).count(), 0)

  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 0, active: true, reason: "Keep the synthetic inventory", requestId: randomUUID(),
  }), "saved")
  await owner.reload()
  await owner.getByRole("status").filter({ hasText: "A preservation hold blocks deletion." }).waitFor()
  await expectReviewCounts(projectCounts, sharedCounts)
  await owner.getByRole("link", { name: "Back to project settings", exact: true }).click()
  await owner.getByRole("button", { name: "Archive project", exact: true }).click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  await expectCounts(savedCounts)
  await owner.goto(deletionReview)
  await owner.getByText("Archived project", { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: "A preservation hold blocks deletion." }).waitFor()
  await expectReviewCounts(projectCounts, sharedCounts)
  const recordRequest = owner.getByRole("button", { name: "Record deletion request", exact: true })
  assert.equal(await recordRequest.count(), 0)

  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 1, active: false, reason: "Synthetic review complete", requestId: randomUUID(),
  }), "saved")
  await owner.reload()
  await owner.getByText("No active preservation hold", { exact: true }).waitFor()
  await owner.getByText("No archive review scheduled.", { exact: true }).waitFor()
  assert.equal(await recordRequest.count(), 0)
  const periods = { archiveDays: 2, discussionDays: null, checkDays: null }
  assert.equal(await saveProjectRetention(pool, projectScope, { base: 0, periods, requestId: randomUUID() }), "saved")
  await owner.reload()
  await owner.getByText("Review opens").waitFor()
  assert.equal(await recordRequest.count(), 0)
  await admin.query(`UPDATE crossclause.project SET archived_at = timestamptz '2000-01-01 01:02:03.123456+00'
    WHERE (organisation_id, project_id) = ($1, $2)`, [organisationId, projectId])
  await owner.reload()
  await recordRequest.waitFor()
  const initial = (await readProjectDeletionReview(pool, projectScope)).selection
  assert.equal(initial.archivedKey, "2000-01-01T01:02:03.123456Z")
  assert.equal(await requestArchivedProjectDeletion(pool, editorScope, initial, randomUUID()), "unavailable")
  assert.equal(await requestArchivedProjectDeletion(pool, { ...projectScope, projectId: otherProjectId }, initial, randomUUID()), "unavailable")

  const checked = owner.getByRole("checkbox", { name: "I reviewed the listed dependencies and confirm this request." })
  await recordRequest.click()
  assert.equal(await checked.evaluate(element => element.validity.valueMissing), true)
  const secondWord = await editor.request.get(`${project}/contracts/${contractId}/versions/${snapshot.id}/print/word`)
  assert.equal(secondWord.status(), 200)
  projectCounts[6] = "2"
  await checked.check()
  await recordRequest.click()
  await owner.getByRole("alert").filter({ hasText: "This review is no longer current." }).waitFor()
  await owner.reload()
  await expectReviewCounts(projectCounts, sharedCounts)
  const reviewed = (await readProjectDeletionReview(pool, projectScope)).selection
  const request = owner.getByRole("status").filter({ hasText: "Deletion request recorded." })
  await checked.check()
  await recordRequest.click()
  const requestId = await request.locator("code").innerText()
  assert.match(requestId, /^[a-f0-9-]{36}$/)
  assert.equal(await requestArchivedProjectDeletion(pool, projectScope, reviewed, requestId), "recorded")
  assert.equal((await editor.request.get(`${project}/contracts/${contractId}`)).status(), 200)

  const readRequests = scope => withOrganisationRead(pool, scope, client => client.query(`
    SELECT request_id, inventory, recorded_by, author_name FROM crossclause.project_deletion_request
    WHERE (organisation_id, project_id) = ($1, $2)
  `, [organisationId, projectId]))
  const { rows: [original] } = await readRequests(projectScope)
  assert.equal(original.request_id, requestId)
  assert.equal(original.inventory.exportEvents, "2")
  assert.equal(original.recorded_by, actorId)
  assert(original.author_name)
  assert.equal((await readRequests(editorScope)).rowCount, 0)
  await assert.rejects(withOrganisationWrite(pool, projectScope, client =>
    client.query("DELETE FROM crossclause.project_deletion_request")), { code: "42501" })
  await assert.rejects(withOrganisationWrite(pool, projectScope, client => client.query(`
    INSERT INTO crossclause.project_deletion_request
      (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
       inventory, request_id, recorded_by, author_name)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  `, [organisationId, projectId, initial.settingsVersion, initial.archivedKey, initial.policyVersion, initial.holdVersion,
    initial.inventory, randomUUID(), actorId, original.author_name])), { code: "42501" })

  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 2, active: true, reason: "Recheck retention dependency", requestId: randomUUID(),
  }), "saved")
  assert.equal(await requestArchivedProjectDeletion(pool, projectScope, reviewed, randomUUID()), "unavailable")
  assert.equal(await requestArchivedProjectDeletion(pool, projectScope, reviewed, requestId), "recorded")
  assert.equal((await readProjectDeletionReview(pool, projectScope)).requestId, null)
  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 3, active: false, reason: "Retention dependency reviewed", requestId: randomUUID(),
  }), "saved")
  const previousPolicy = (await readProjectDeletionReview(pool, projectScope)).selection
  assert.equal(await saveProjectRetention(pool, projectScope, {
    base: 1, periods: { ...periods, discussionDays: 10 }, requestId: randomUUID(),
  }), "saved")
  assert.equal(await requestArchivedProjectDeletion(pool, projectScope, previousPolicy, randomUUID()), "unavailable")
  const current = (await readProjectDeletionReview(pool, projectScope)).selection
  assert.deepEqual(await Promise.all(
    [randomUUID(), randomUUID()].map(id => requestArchivedProjectDeletion(pool, projectScope, current, id)),
  ), ["recorded", "recorded"])
  assert.equal((await readRequests(projectScope)).rowCount, 2)

  await owner.getByRole("link", { name: "Back to project settings", exact: true }).click()
  await owner.getByRole("button", { name: "Restore project", exact: true }).click()
  await owner.getByText("Active", { exact: true }).waitFor()
  await expectCounts(savedCounts)
  await owner.goto(deletionReview)
  await expectReviewCounts(projectCounts, sharedCounts)
  const restored = await readProjectDeletionReview(pool, projectScope)
  assert.equal(restored.archivedAt, null)
  assert.equal(restored.requestId, null)
  assert.equal(await requestArchivedProjectDeletion(pool, projectScope, current, randomUUID()), "unavailable")

  const projectHistory = organisation + "/project-deletions"
  const historyTitle = "Completed project deletions"
  await owner.goto(organisation)
  await owner.getByRole("link", { name: historyTitle, exact: true }).click()
  await owner.getByRole("status").filter({ hasText: "There are no completed deletions on this page." }).waitFor()
  await editor.goto(organisation)
  assert.equal(await editor.getByRole("link", { name: historyTitle, exact: true }).count(), 0)
  assert.equal((await editor.request.get(projectHistory)).status(), 404)

  const deletedProjects = Array.from({ length: 27 }, () => ({ id: randomUUID(), operation: randomUUID() }))
  const sharedRequestId = randomUUID()
  const deletedIds = deletedProjects.map(item => item.id)
  await admin.query(`
    INSERT INTO crossclause.project_deletion_request
      (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
       inventory, request_id, recorded_by, author_name)
    SELECT $1, project_id, 1, '2000-02-01Z'::timestamptz, 1, 0,
      '{}'::jsonb, $3, $4, 'Browser Owner'
    FROM unnest($2::uuid[]) AS item(project_id)
  `, [organisationId, deletedIds, sharedRequestId, actorId])
  await admin.query(`
    INSERT INTO crossclause.project_deletion_operation
      (organisation_id, project_id, request_id, operation_id, source_created_at, decision, decided_at)
    SELECT $1, project_id, $4, operation_id, '2000-01-01Z'::timestamptz, 'completed',
      '2000-02-02Z'::timestamptz - position * interval '1 second'
    FROM unnest($2::uuid[], $3::uuid[]) WITH ORDINALITY AS item(project_id, operation_id, position)
  `, [organisationId, deletedIds, deletedProjects.map(item => item.operation), sharedRequestId])
  await admin.query(`
    INSERT INTO crossclause.project_backup_expiry_report
      (organisation_id, project_id, request_id, inspected_at, state, affected_archives,
       unknown_archives, inventory_changed, last_expiry_at)
    VALUES ($1, $2, $6, '2000-02-03Z', 'dated', 2, 0, false, clock_timestamp() + interval '10 days'),
           ($1, $3, $6, '2000-02-03Z', 'dated', 1, 0, false, '2000-02-10Z'),
           ($1, $4, $6, '2000-02-03Z', 'none', 0, 0, false, NULL),
           ($1, $5, $6, '2000-02-03Z', 'unknown', 1, 1, false, NULL)
  `, [organisationId, ...deletedIds.slice(0, 4), sharedRequestId])
  const { rows: editorReports } = await withOrganisationRead(pool, editorScope, connection =>
    connection.query("SELECT FROM crossclause.project_backup_expiry_report"))
  assert.equal(editorReports.length, 0)

  await owner.reload()
  const projectRows = owner.getByRole("article")
  assert.deepEqual(await projectRows.getByRole("heading").allTextContents(),
    deletedIds.slice(0, 25).map(id => "Project " + id))
  const stateText = [
    /^Last scheduled backup expiry /, /Last scheduled backup expiry has passed/,
    /The inspected directory held no matching backups/, /Backup expiry could not be established/,
    /No backup expiry report has been published/,
  ]
  for (const [index, label] of stateText.entries()) {
    await projectRows.nth(index).getByText(label, { exact: false }).waitFor()
  }
  await projectRows.first().getByText("2 matching archives", { exact: true }).waitFor()
  await projectRows.first().getByText(sharedRequestId, { exact: true }).waitFor()
  assert.equal((await owner.request.get(`${organisation}/projects/${deletedIds[0]}`)).status(), 404)
  const older = owner.getByRole("link", { name: "Older deletions", exact: true })
  assert.match(await older.getAttribute("href"), new RegExp(deletedProjects[24].operation + "$"))
  await older.click()
  await projectRows.last().getByRole("heading", { name: "Project " + deletedIds.at(-1), exact: true }).waitFor()
  assert.deepEqual(await projectRows.getByRole("heading").allTextContents(),
    deletedIds.slice(25).map(id => "Project " + id))
  await owner.getByRole("link", { name: "Newest deletions", exact: true }).click()
  await projectRows.first().getByRole("heading", { name: "Project " + deletedIds[0], exact: true }).waitFor()
  assert.equal((await owner.request.get(projectHistory + "?before=invalid")).status(), 404)

  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(deletionReview)
  await owner.getByRole("heading", { name: "Проверка перед удалением проекта", exact: true }).waitFor()
  assert.deepEqual(await owner.getByRole("region", { name: "Данные проекта", exact: true }).locator("dd").allTextContents(), projectCounts)
  await owner.goto(projectHistory)
  await owner.getByRole("heading", { name: "Удалённые проекты", exact: true }).waitFor()
  await owner.getByText("Срок хранения резервных копий неизвестен.", { exact: true }).waitFor()

  const longProjectId = randomUUID()
  const longProjectName = "W".repeat(160)
  assert(await createProject(pool, projectScope, longProjectId, longProjectName))
  await owner.setViewportSize({ width: 390, height: 900 })
  await owner.goto(`${organisation}/projects/${longProjectId}/settings/deletion-review`)
  await owner.getByRole("main").getByText(longProjectName, { exact: true }).waitFor()
  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.equal(overflow, 0)
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
