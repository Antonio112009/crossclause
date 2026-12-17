// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, listContractNotes, listDiscussionColleagues, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listReplyNotifications } from "../../../src/server/reply-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })
const unread = (page, count) => page.getByRole("status").filter({ hasText: new RegExp("^" + count + " unread$") })
const reviewer = { name: "Synthetic Mention Reviewer", email: "mention-reviewer@example.test", role: "reviewer", password }
const other = { name: "Synthetic Unassigned Editor", email: "unassigned-editor@example.test", role: "editor", password }

try {
  const ownerPage = await browser.newPage()
  const reviewerPage = await browser.newPage()
  const otherPage = await browser.newPage()
  for (const page of [ownerPage, reviewerPage, otherPage]) page.setDefaultTimeout(7500)
  await enrolFirstSession(ownerPage, { origin, email: "owner@example.test", password })
  await ownerPage.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await ownerPage.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const workspace = ownerPage.url()
  const organisationId = new URL(workspace).pathname.split("/").at(-1)
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const otherScope = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project for mentions"))
  assert(await createProject(pool, otherScope, otherScope.projectId, "Other project"))
  assert(await createContract(pool, scope, "Synthetic mention agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const inbox = workspace + "/notifications"
  await ownerPage.goto(project + "/people")
  await registerColleague(ownerPage, reviewerPage, reviewer)
  await enrolFirstSession(reviewerPage, { origin, ...reviewer })
  await ownerPage.goto(workspace + "/projects/" + otherScope.projectId + "/people")
  await registerColleague(ownerPage, otherPage, other)
  const [recipient] = await listProjectAccess(pool, scope)
  const [unassigned] = await listProjectAccess(pool, otherScope)
  const recipientScope = { ...scope, actorId: recipient.id }
  const unassignedScope = { ...scope, actorId: unassigned.id }

  assert.deepEqual(await listDiscussionColleagues(pool, scope), [{ id: recipient.id, name: reviewer.name }])
  assert.deepEqual(await listDiscussionColleagues(pool, recipientScope), [{ id: actorId, name: "Browser Owner" }])
  assert.deepEqual(await withOrganisationRead(pool, unassignedScope, async client => (await client.query(
    "SELECT FROM crossclause.discussion_colleagues($1, $2)", [organisationId, scope.projectId])).rows), [])
  const { draft } = await readContract(pool, scope)
  const note = { id: randomUUID(), revision: 1, clause: draft.order[0], reason: "note", body: "Synthetic internal question." }
  assert(await createClauseNote(pool, recipientScope, note))
  const invalid = { id: randomUUID(), noteId: note.id, kind: "reply", body: "Rejected mention." }
  assert.equal(await recordClauseActivity(pool, scope, { ...invalid, mentionId: unassigned.id }), null)
  assert.equal(await recordClauseActivity(pool, scope, { ...invalid, mentionId: actorId }), null)
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    INSERT INTO crossclause.clause_note_activity (organisation_id, project_id, contract_id, note_id, activity_id,
      position, kind, body, applied, author_id, author_name, mention_id, mention_name)
    VALUES ($1, $2, $3, $4, $5, 1, 'reply', 'Rejected database mention', true, $6, 'Browser Owner', $7, $8)
  `, [organisationId, scope.projectId, scope.contractId, note.id, randomUUID(), actorId, unassigned.id, other.name])),
  { code: "42501" })

  const notesUrl = contract + "/notes"
  await ownerPage.goto(notesUrl)
  await ownerPage.locator("summary").filter({ hasText: /^Reply$/ }).click()
  const select = ownerPage.getByLabel("Mention a colleague")
  assert.equal(await select.getByRole("option", { name: "@" + other.name }).count(), 0)
  await select.selectOption(recipient.id)
  await ownerPage.getByLabel("Reply", { exact: true }).fill("Could you explain the timing?")
  await button(ownerPage, "Post reply").click()
  await ownerPage.getByText("Mentioned @" + reviewer.name, { exact: true }).waitFor()
  const [discussion] = await listContractNotes(pool, scope)
  const [reply] = discussion.activity
  assert.equal(await recordClauseActivity(pool, scope, {
    id: reply.id, noteId: note.id, kind: "reply", body: reply.body, mentionId: recipient.id,
  }), "recorded")
  assert.equal((await listReplyNotifications(pool, recipientScope)).unread, 1)
  assert.equal((await listReplyNotifications(pool, recipientScope, { type: "reply" })).unread, 0)
  assert.equal((await listReplyNotifications(pool, unassignedScope)).unread, 0)

  await reviewerPage.goto(inbox)
  await unread(reviewerPage, 1).waitFor()
  await reviewerPage.getByText("Browser Owner mentioned you in a reply", { exact: true }).waitFor()
  await reviewerPage.getByLabel("Type", { exact: true }).selectOption("mention")
  await button(reviewerPage, "Filter notifications").click()
  await reviewerPage.waitForURL(/type=mention$/)
  await unread(reviewerPage, 1).waitFor()
  const [received] = (await listReplyNotifications(pool, recipientScope, { type: "mention" })).notifications
  assert.equal(received.activityId, reply.id)
  await button(reviewerPage, "Mark all read").click()
  await unread(reviewerPage, 0).waitFor()
  await reviewerPage.getByRole("link", { name: "Open discussion", exact: true }).click()
  await reviewerPage.waitForURL(notesUrl + "#note-" + note.id)
  await reviewerPage.getByText("Could you explain the timing?", { exact: true }).waitFor()

  await ownerPage.goto(project + "/people")
  await button(ownerPage, "Remove access for " + reviewer.name).click()
  await button(ownerPage, "Remove access for " + reviewer.name).waitFor({ state: "hidden" })
  assert.equal(await recordClauseActivity(pool, scope, { ...invalid, mentionId: recipient.id }), null)
  assert.equal((await listReplyNotifications(pool, recipientScope, { type: "mention" })).notifications.length, 0)
  await reviewerPage.goto(inbox)
  await unread(reviewerPage, 0).waitFor()
  assert.equal((await reviewerPage.request.get(notesUrl)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
