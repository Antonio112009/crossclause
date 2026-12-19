// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { addClause, removeClause } from "../../../src/lib/contract.ts"
import { setClauseReaction } from "../../../src/server/clause-reactions.ts"
import { createClauseNote, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { createOrganisation, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { listDueDiscussions, readProjectRetention, saveProjectRetention } from "../../../src/server/project-retention.ts"
import { createProject, readProjectSettings } from "../../../src/server/projects.ts"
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
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const retentionRegion = page => page.getByRole("region", { name: "Retention periods", exact: true })
const day = 86_400_000

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const stale = await ownerContext.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, stale, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, projectId: randomUUID(), actorId, contractId: randomUUID() }
  const project = workspace + "/projects/" + scope.projectId
  const settings = project + "/settings"
  const discussionReview = settings + "/discussion-review"
  assert(await createProject(pool, scope, scope.projectId, "Synthetic retention project"))
  assert(await createContract(pool, scope, "Synthetic retention agreement"))
  const { draft } = await readContract(pool, scope)
  const notes = []
  for (const body of ["An idle discussion.", "A discussion with a later reply."]) {
    const note = await createClauseNote(pool, scope, { id: randomUUID(), revision: 1, clause: draft.order[0], reason: "note", body })
    assert(note)
    notes.push(note)
  }
  const [idle, reactivated] = notes
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Retention evidence" })
  const completedId = randomUUID()
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, completedId, 1))
  assert(await processIntegrityRun(pool))
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, randomUUID(), 1))
  const other = { ...scope, organisationId: randomUUID(), projectId: randomUUID() }
  assert(await createOrganisation(pool, other, "Synthetic retention neighbour"))
  assert(await createProject(pool, other, other.projectId, "Neighbour project"))
  assert.equal(await readProjectRetention(pool, { ...other, projectId: scope.projectId }), null)

  await owner.goto(project + "/people")
  const invitee = { email: "retention-editor@example.test", name: "Retention fixture editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const [access] = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: access.id }
  const initialPeriods = { archiveDays: 30, discussionDays: 2, checkDays: 1 }
  assert.equal((await editor.request.get(settings)).status(), 404)
  assert.equal((await editor.request.get(discussionReview)).status(), 404)
  assert.equal((await owner.request.get(discussionReview.replace(organisationId, other.organisationId))).status(), 404)
  await owner.goto(discussionReview)
  await owner.getByRole("status").getByText("No review scheduled", { exact: true }).waitFor()
  assert.equal(await readProjectRetention(pool, editorScope), null)
  assert.equal(await saveProjectRetention(pool, editorScope, { base: 0, requestId: randomUUID(), periods: initialPeriods }), "unavailable")
  assert(await recordClauseActivity(pool, scope, {
    noteId: reactivated.id, id: randomUUID(), kind: "reply", body: "A more recent synthetic reply.",
  }))

  await Promise.all([owner.goto(settings), stale.goto(settings)])
  const retention = retentionRegion(owner)
  const archiveDays = retention.getByLabel("Archived project (days)", { exact: true })
  const discussionDays = retention.getByLabel("Internal discussions (days)", { exact: true })
  const checkDays = retention.getByLabel("Completed integrity checks (days)", { exact: true })
  assert.equal(await archiveDays.inputValue(), "")
  await archiveDays.fill("30")
  await discussionDays.fill("2")
  await checkDays.fill("1")
  await button(retention, "Save retention periods").click()
  await retention.getByText("Saved by Browser Owner", { exact: false }).waitFor()
  await retention.getByText("Starts when the project is archived", { exact: true }).waitFor()
  assert.equal(await discussionDays.inputValue(), "2")
  assert.equal((await readProjectRetention(pool, scope)).version, 1)
  assert.equal((await readProjectRetention(pool, other)).version, 0)
  const staleRegion = retentionRegion(stale)
  const stalePeriod = staleRegion.getByLabel("Archived project (days)", { exact: true })
  await stalePeriod.fill("90")
  await button(staleRegion, "Save retention periods").click()
  await staleRegion.getByRole("alert").getByText(/retention periods changed/).waitFor()
  assert.equal(await stalePeriod.inputValue(), "90")

  const competing = [45, 60].map(days => ({
    base: 1, requestId: randomUUID(), periods: { ...initialPeriods, archiveDays: days },
  }))
  const outcomes = await Promise.all(competing.map(input => saveProjectRetention(pool, scope, input)))
  assert.deepEqual(outcomes.toSorted(), ["conflict", "saved"])
  const winner = competing[outcomes.indexOf("saved")]
  const latest = { base: 2, requestId: randomUUID(), periods: { ...winner.periods, archiveDays: 90 } }
  assert.equal(await saveProjectRetention(pool, scope, latest), "saved")
  assert.equal(await saveProjectRetention(pool, scope, winner), "saved")
  assert.equal(await saveProjectRetention(pool, scope, { ...winner, periods: { ...winner.periods, archiveDays: 10 } }), "conflict")
  assert.equal(await saveProjectRetention(pool, scope, { ...latest, base: 3, requestId: randomUUID() }), "unchanged")
  assert.equal(await saveProjectRetention(pool, scope, { ...latest, base: 3, periods: { ...latest.periods, discussionDays: 0 } }), "invalid")
  const values = [scope.organisationId, scope.projectId]
  const history = await withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT version, archive_days, author_name FROM crossclause.project_retention_event
    WHERE organisation_id = $1 AND project_id = $2 ORDER BY version
  `, values)).rows)
  assert.deepEqual(history.map(row => [row.version, row.archive_days, row.author_name]),
    [[1, 30, "Browser Owner"], [2, winner.periods.archiveDays, "Browser Owner"], [3, 90, "Browser Owner"]])
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.project_retention_event SET archive_days = 4
    WHERE organisation_id = $1 AND project_id = $2 AND version = 1
  `, values)), { code: "42501" })

  await owner.goto(settings)
  await button(owner, "Archive project").click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  const { archivedAt } = await readProjectSettings(pool, scope)
  const asOf = new Date(Math.max(idle.createdAt.getTime(), reactivated.createdAt.getTime()) + 2 * day + 1)
  const candidate = await readProjectRetention(pool, scope, asOf)
  assert.equal(candidate.archiveReviewAt.getTime(), archivedAt.getTime() + 90 * day)
  assert.equal(candidate.archiveDue, false)
  assert.equal(candidate.discussionsDue, "1")
  assert.equal(candidate.checksDue, "1")
  const later = new Date(archivedAt.getTime() + 90 * day + 10)
  const allDue = await readProjectRetention(pool, scope, later)
  assert.equal(allDue.archiveDue, true)
  assert.equal(allDue.discussionsDue, "2")
  assert.equal(allDue.checksDue, "1", "queued checks are excluded")
  const hold = owner.getByRole("region", { name: "Preservation hold", exact: true })
  await hold.getByLabel("Hold reason", { exact: true }).fill("Preserve the synthetic records.")
  await button(hold, "Place hold").click()
  await retention.getByRole("status").getByText(/review is paused/).waitFor()
  await stale.goto(discussionReview)
  await stale.getByRole("status").getByText(/review is paused/).waitFor()
  assert.equal(await stale.getByRole("link", { name: "Open discussion" }).count(), 0)
  const paused = await readProjectRetention(pool, scope, later)
  assert.deepEqual(
    [paused.held, paused.archiveReviewAt, paused.archiveDue, paused.discussionsDue, paused.checksDue],
    [true, null, false, null, null],
  )
  assert.equal(await archiveDays.inputValue(), "90")
  await hold.getByLabel("Hold reason", { exact: true }).fill("The synthetic preservation request ended.")
  await button(hold, "Release hold").click()
  await hold.getByText("No active hold", { exact: true }).waitFor()
  assert.equal((await readProjectRetention(pool, scope, later)).archiveDue, true)

  await button(owner, "Restore project").click()
  await owner.getByText("Active", { exact: true }).waitFor()
  assert.equal((await readProjectRetention(pool, scope, later)).archiveReviewAt, null)

  const emptyReview = owner.getByRole("link", { name: "Review discussions", exact: true })
  await emptyReview.click()
  await owner.getByText("No discussions due for review on this page.", { exact: true }).waitFor()
  const replyId = randomUUID()
  assert(await recordClauseActivity(pool, scope, { noteId: idle.id, id: replyId, kind: "reply", body: "An older reply." }))
  assert.equal(await setClauseReaction(pool, scope, { noteId: idle.id, kind: "acknowledged", active: true }), "saved")
  for (let index = 0; index < 25; index++) {
    assert(await createClauseNote(pool, scope, {
      id: randomUUID(), revision: 1, clause: draft.order[0], reason: "note", body: "A synthetic earlier discussion.",
    }))
  }
  const old = new Date(Date.now() - 3 * day)
  await admin.query(`UPDATE crossclause.clause_note SET created_at = $4
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)`,
  [organisationId, scope.projectId, scope.contractId, old])
  await admin.query(`UPDATE crossclause.clause_note_activity SET created_at = $4
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND activity_id = $5`,
  [organisationId, scope.projectId, scope.contractId, old, replyId])
  assert.equal((await readProjectRetention(pool, scope)).discussionsDue, "26")
  const first = await listDueDiscussions(pool, scope)
  const second = await listDueDiscussions(pool, scope, first.next)
  const all = [...first.discussions, ...second.discussions]
  assert.equal(new Set(all.map(({ noteId }) => noteId)).size, 26)
  assert.equal(second.next, null)
  assert.equal(all.some(({ noteId }) => noteId === reactivated.id), false)
  const idleReview = all.find(({ noteId }) => noteId === idle.id)
  assert.deepEqual([idleReview.revision, idleReview.replies, idleReview.reactions, new Date(idleReview.activityAt)], [1, 1, 1, old])

  const extended = addClause(draft, draft.order[0], `clause-${randomUUID()}`, "Remaining clause")
  assert(extended)
  assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), base: 1, draft: removeClause(extended, draft.order[0]),
  })).status, "saved")
  await owner.goto(settings)
  await button(owner, "Archive project").click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "Review discussions", exact: true }).click()
  await owner.waitForURL(discussionReview)
  await owner.getByRole("heading", { name: "Discussions due for review", exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: "Open discussion", exact: true }).count(), 25)
  await owner.getByRole("link", { name: "Next page", exact: true }).click()
  await owner.getByRole("link", { name: "First page", exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: "Open discussion", exact: true }).count(), 1)
  await owner.getByRole("link", { name: "First page", exact: true }).click()
  await owner.getByRole("link", { name: "Next page", exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: "Open discussion", exact: true }).count(), 25)
  if (second.discussions.some(({ noteId }) => noteId === idle.id)) {
    await owner.getByRole("link", { name: "Next page", exact: true }).click()
  }
  const exactDiscussion = owner.locator(`a[href$="#note-${idle.id}"]`)
  await exactDiscussion.locator("..").getByText("1 reply · 1 reaction", { exact: true }).waitFor()
  assert.equal(await owner.getByText("An idle discussion.", { exact: true }).count(), 0)
  await exactDiscussion.click()
  const removed = owner.getByRole("region", { name: "Removed clauses", exact: true })
  await removed.locator("#note-" + idle.id).getByText("An idle discussion.", { exact: true }).waitFor()
  assert.equal(new URL(owner.url()).hash, "#note-" + idle.id)

  await owner.goto(settings)
  await button(owner, "Restore project").click()
  await owner.getByText("Active", { exact: true }).waitFor()
  await discussionDays.fill("")
  await button(retention, "Save retention periods").click()
  await retention.getByText("No review scheduled", { exact: true }).waitFor()
  const cleared = await readProjectRetention(pool, scope, later)
  assert.equal(cleared.version, 4)
  assert.equal(cleared.discussionsDue, null)
  assert.equal(cleared.checksDue, "1")
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
