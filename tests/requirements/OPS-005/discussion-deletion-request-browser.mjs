// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { setClauseReaction } from "../../../src/server/clause-reactions.ts"
import { createClauseNote, readClauseNote, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { requestDiscussionDeletion } from "../../../src/server/discussion-deletion-requests.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { saveProjectHold } from "../../../src/server/project-holds.ts"
import { listDueDiscussions, saveProjectRetention } from "../../../src/server/project-retention.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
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
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, projectId: randomUUID(), contractId: randomUUID(), actorId }
  const project = workspace + "/projects/" + scope.projectId
  const review = project + "/settings/discussion-review"
  const completedReview = review + "/completed"
  const periods = { archiveDays: null, discussionDays: 2, checkDays: null }
  assert(await createProject(pool, scope, scope.projectId, "Discussion retention project"))
  assert(await createContract(pool, scope, "Synthetic agreement"))
  const { draft } = await readContract(pool, scope)
  const noteIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  const [selected, changedReply, changedReaction, competing] = noteIds
  for (const id of noteIds) {
    assert(await createClauseNote(pool, scope, {
      id, revision: 1, clause: draft.order[0], reason: "note", body: "Synthetic confidential discussion text.",
    }))
  }
  await admin.query(`UPDATE crossclause.clause_note SET created_at = now() - interval '100 hours'
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)`,
  [organisationId, scope.projectId, scope.contractId])
  assert.equal(await saveProjectRetention(pool, scope, { base: 0, periods, requestId: randomUUID() }), "saved")
  const candidates = async () => new Map((await listDueDiscussions(pool, scope)).discussions.map(item => [item.noteId, item]))
  const first = await candidates()
  assert.equal(first.size, noteIds.length)

  await owner.goto(project + "/people")
  const invitee = { email: "discussion-retention-editor@example.test", name: "Discussion retention editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const [grant] = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: grant.id }
  assert.equal((await editor.request.get(review)).status(), 404)
  assert.equal((await editor.request.get(completedReview)).status(), 404)
  assert.equal(await requestDiscussionDeletion(pool, editorScope, first.get(selected), randomUUID()), "unavailable")

  await owner.goto(review)
  await owner.getByRole("link", { name: "Completed deletions", exact: true }).click()
  await owner.getByRole("heading", { name: "Completed discussion deletions", exact: true }).waitFor()
  await owner.getByText("There are no completed deletions on this page.", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "Back to deletion review", exact: true }).click()
  await owner.waitForURL(review)
  const row = noteId => owner.locator(`li:has(a[href$="#note-${noteId}"])`)
  const openForm = async noteId => {
    const item = row(noteId)
    await item.getByText("Request deletion", { exact: true }).click()
    const checkbox = item.getByRole("checkbox")
    assert.equal(await checkbox.isChecked(), false)
    await checkbox.check()
    return item.getByRole("button", { name: "Confirm deletion request", exact: true })
  }
  const staleForm = await openForm(selected)
  assert.equal(await saveProjectRetention(pool, scope, {
    base: 1, periods: { ...periods, discussionDays: 3 }, requestId: randomUUID(),
  }), "saved")
  await staleForm.click()
  await row(selected).getByRole("alert").getByText(/retention status has changed/).waitFor()

  const current = await candidates()
  assert(await recordClauseActivity(pool, scope, {
    id: randomUUID(), noteId: changedReply, kind: "reply", body: "A new confidential reply.",
  }))
  assert.equal(await requestDiscussionDeletion(pool, scope, current.get(changedReply), randomUUID()), "unavailable")
  assert.equal(await setClauseReaction(pool, scope, { noteId: changedReaction, kind: "useful", active: true }), "saved")
  assert.equal(await requestDiscussionDeletion(pool, scope, current.get(changedReaction), randomUUID()), "unavailable")
  const sibling = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, sibling, sibling.projectId, "Another project"))
  assert.equal(await requestDiscussionDeletion(pool, sibling, current.get(selected), randomUUID()), "unavailable")

  const competingRequests = [randomUUID(), randomUUID()]
  const sameDiscussion = current.get(competing)
  assert.deepEqual(await Promise.all(competingRequests.map(id => requestDiscussionDeletion(pool, scope, sameDiscussion, id))),
    ["recorded", "recorded"])
  const recorded = (await candidates()).get(competing).confirmation.requestId
  assert(competingRequests.includes(recorded))
  assert.equal(await requestDiscussionDeletion(pool, scope, sameDiscussion, recorded), "recorded")

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await owner.reload()
  const request = await openForm(selected)
  await request.click()
  await row(selected).getByRole("status").getByText(/Request recorded by Browser Owner/).waitFor()
  const chosen = (await candidates()).get(selected)
  assert.equal(await row(selected).getByText(chosen.confirmation.requestId, { exact: true }).count(), 1)
  assert.equal(await row(selected).getByText("Synthetic confidential discussion text.", { exact: true }).count(), 0)
  assert.equal((await readClauseNote(pool, scope, selected)).body, "Synthetic confidential discussion text.")

  const events = actor => withOrganisationRead(pool, actor, async client => (await client.query(`
    SELECT note_id, request_id, author_name FROM crossclause.discussion_deletion_request
    WHERE (organisation_id, project_id) = ($1, $2) ORDER BY note_id
  `, [organisationId, scope.projectId])).rows)
  const history = await events(scope)
  assert.equal(history.length, 2)
  assert(history.every(event => event.author_name === "Browser Owner"))
  assert.deepEqual(await events(editorScope), [])
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.discussion_deletion_request SET author_name = 'Unattributed'
    WHERE (organisation_id, project_id) = ($1, $2)
  `, [organisationId, scope.projectId])), { code: "42501" })

  assert.equal(await saveProjectHold(pool, scope, { base: 0, active: true, reason: "Preserve the discussion", requestId: randomUUID() }), "saved")
  await owner.reload()
  await owner.getByRole("status").getByText(/review is paused/).waitFor()
  await owner.goto(project + "/settings")
  await owner.getByRole("link", { name: "Review discussions", exact: true }).click()
  await owner.getByRole("link", { name: "Completed deletions", exact: true }).click()
  await owner.getByText("There are no completed deletions on this page.", { exact: true }).waitFor()
  assert.equal(await requestDiscussionDeletion(pool, scope, chosen, chosen.confirmation.requestId), "recorded")
  assert.equal(await requestDiscussionDeletion(pool, scope, chosen, randomUUID()), "unavailable")
  assert.equal(await saveProjectHold(pool, scope, { base: 1, active: false, reason: "Review may continue", requestId: randomUUID() }), "saved")
  assert.equal((await candidates()).get(selected).confirmation, null)
  assert.equal(await requestDiscussionDeletion(pool, scope, chosen, randomUUID()), "unavailable")
  assert.deepEqual(await events(scope), history)

  const reviews = await candidates()
  const expiredRequest = randomUUID()
  const unknownRequest = randomUUID()
  for (const [noteId, requestId] of [[selected, expiredRequest], [competing, unknownRequest]]) {
    assert.equal(await requestDiscussionDeletion(pool, scope, reviews.get(noteId), requestId), "recorded")
    const { rows } = await admin.query("SELECT crossclause.complete_discussion_deletion($1, $2, $3) AS result",
      [organisationId, scope.projectId, requestId])
    assert.equal(rows[0].result, "completed")
    assert.equal(await readClauseNote(pool, scope, noteId), null)
  }

  await owner.goto(completedReview)
  const completion = requestId => owner.locator("#completed-deletion-" + requestId).locator("..")
  await completion(expiredRequest).getByText("No backup expiry report has been published.", { exact: true }).waitFor()
  await admin.query(`
    INSERT INTO crossclause.discussion_backup_expiry_report
      (organisation_id, project_id, request_id, inspected_at, state, affected_archives,
       unknown_archives, inventory_changed, last_expiry_at)
    VALUES ($1, $2, $3, now(), 'dated', 2, 0, false, now() - interval '24 hours'),
      ($1, $2, $4, now(), 'unknown', 0, 1, false, NULL)
  `, [organisationId, scope.projectId, expiredRequest, unknownRequest])
  await admin.query(`
    WITH older AS (
      INSERT INTO crossclause.discussion_deletion_request
        (organisation_id, project_id, contract_id, note_id, anchor_revision, policy_version, hold_version,
         activity_position, reaction_count, request_id, recorded_by, author_name)
      SELECT $1, $2, $3, gen_random_uuid(), 1, 2, 2, 0, 0, gen_random_uuid(), $4, 'Browser Owner'
      FROM generate_series(1, 25) RETURNING organisation_id, project_id, request_id
    )
    INSERT INTO crossclause.discussion_deletion_outcome (organisation_id, project_id, request_id, decision, recorded_at)
    SELECT organisation_id, project_id, request_id, 'completed', '2001-01-01Z' FROM older
  `, [organisationId, scope.projectId, scope.contractId, scope.actorId])
  await owner.reload()
  await completion(expiredRequest).getByText("Last scheduled backup expiry has passed", { exact: false }).waitFor()
  await completion(expiredRequest).getByText("2 matching archives", { exact: true }).waitFor()
  await completion(unknownRequest).getByText("Backup expiry could not be established.", { exact: true }).waitFor()
  assert.equal(await owner.getByText("Synthetic confidential discussion text.", { exact: true }).count(), 0)
  assert.equal(await owner.locator(".organisation-list > li").count(), 25)
  await owner.getByRole("link", { name: "Older deletions", exact: true }).click()
  await owner.getByRole("link", { name: "Newest deletions", exact: true }).waitFor()
  assert.equal(await owner.locator(".organisation-list > li").count(), 2)
  await owner.getByRole("link", { name: "Newest deletions", exact: true }).click()
  await completion(expiredRequest).getByText("2 matching archives", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
