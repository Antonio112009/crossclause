// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, listContractNotes, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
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
const button = (root, name) => root.getByRole("button", { name, exact: true })
const assignment = root => root.locator("summary").filter({ hasText: /^Assign discussion$/ })
const recipientInfo = { name: "Synthetic Assigned Reviewer", email: "assign-reviewer@example.test", role: "reviewer", password }

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for assignments"))
  assert(await createContract(pool, scope, "Synthetic assigned agreement"))
  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  await registerColleague(owner, reviewer, recipientInfo)
  await enrolFirstSession(reviewer, { origin, ...recipientInfo })
  const [recipient] = await listProjectAccess(pool, scope)
  const recipientScope = { ...scope, actorId: recipient.id }
  const { draft } = await readContract(pool, scope)
  const flag = { id: randomUUID(), revision: 1, clause: draft.order[0], reason: "unresolved", body: "Synthetic question to assign." }
  assert(await createClauseNote(pool, scope, flag))
  const notesUrl = project + "/contracts/" + scope.contractId + "/notes"
  await owner.goto(notesUrl)
  const thread = owner.locator("#note-" + flag.id)
  await assignment(thread).click()
  await thread.getByLabel("Assignee", { exact: true }).selectOption(recipient.id)
  await button(thread, "Save assignee").click()
  await thread.getByText("Assigned to " + recipientInfo.name, { exact: true }).waitFor()
  await button(thread, "Resolve discussion").waitFor()
  const [initial] = await listContractNotes(pool, scope)
  const [event] = initial.activity
  assert.deepEqual(event.assignee, { id: recipient.id, name: recipientInfo.name })
  assert.equal(await recordClauseActivity(pool, scope, { id: event.id, noteId: flag.id, kind: "assign", assigneeId: recipient.id }), "recorded")
  assert.equal(await recordClauseActivity(pool, scope, { id: randomUUID(), noteId: flag.id, kind: "assign", assigneeId: recipient.id }), "unchanged")
  assert.equal(await recordClauseActivity(pool, scope, { id: randomUUID(), noteId: flag.id, kind: "assign", assigneeId: randomUUID() }), null)
  assert.equal((await listReplyNotifications(pool, recipientScope, { type: "assignment" })).unread, 1)

  await reviewer.goto(workspace + "/notifications?type=assignment")
  await reviewer.getByText("Browser Owner assigned a discussion to you", { exact: true }).waitFor()
  await reviewer.getByRole("link", { name: "Open discussion", exact: true }).click()
  await reviewer.waitForURL(notesUrl + "#note-" + flag.id)
  await owner.goto(workspace + "/questions")
  await owner.getByRole("region", { name: "Open clause flags" }).getByText("Assigned to " + recipientInfo.name).waitFor()

  await owner.goto(notesUrl)
  await button(thread, "Resolve discussion").click()
  await button(thread, "Reopen discussion").waitFor()
  await assignment(thread).click()
  await thread.getByLabel("Assignee", { exact: true }).selectOption(actorId)
  await button(thread, "Save assignee").click()
  await thread.getByText("Assigned to Browser Owner", { exact: true }).waitFor()
  await button(thread, "Reopen discussion").waitFor()
  assert.equal((await listReplyNotifications(pool, scope, { type: "assignment" })).unread, 0)
  await assignment(thread).click()
  await thread.getByLabel("Assignee", { exact: true }).selectOption("")
  await button(thread, "Save assignee").click()
  await thread.getByText("Cleared the assignment.", { exact: true }).waitFor()
  await button(thread, "Reopen discussion").waitFor()

  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + recipientInfo.name).click()
  await button(owner, "Remove access for " + recipientInfo.name).waitFor({ state: "hidden" })
  assert.equal(await recordClauseActivity(pool, scope, { id: randomUUID(), noteId: flag.id, kind: "assign", assigneeId: recipient.id }), null)
  assert.equal((await listReplyNotifications(pool, recipientScope, { type: "assignment" })).notifications.length, 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
