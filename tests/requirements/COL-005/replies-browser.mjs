// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { listReplyNotifications, markReplyNotificationsRead, setReplyNotificationRead } from "../../../src/server/reply-notifications.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })
const unread = (page, count) => page.getByRole("status").filter({ hasText: new RegExp(`^${count} unread$`) })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const inbox = organisation + "/notifications"
  await owner.getByLabel("Project name").fill("Reply notification project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Reply notification project", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const contractId = randomUUID()
  const scope = { organisationId, projectId, contractId, actorId }
  const contract = project + "/contracts/" + contractId
  assert(await createContract(pool, scope, "Synthetic notification contract"))
  const initial = await readContract(pool, scope)
  const clause = initial.draft.order[0]
  await owner.goto(project + "/people")
  const colleague = { email: "editor@example.test", name: "Reply Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const [grant] = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: grant.id }

  const ownerNote = { id: randomUUID(), revision: 1, clause, reason: "note", body: "Synthetic question from the owner." }
  const editorNote = { id: randomUUID(), revision: 1, clause, reason: "note", body: "Synthetic question from the editor." }
  assert(await createClauseNote(pool, scope, ownerNote))
  assert(await createClauseNote(pool, editorScope, editorNote))
  const firstReply = { id: randomUUID(), noteId: ownerNote.id, kind: "reply", body: "A private reply from the editor." }
  const secondReply = { id: randomUUID(), noteId: editorNote.id, kind: "reply", body: "A private reply from the owner." }
  assert.equal(await recordClauseActivity(pool, editorScope, firstReply), "recorded")
  assert.equal(await recordClauseActivity(pool, editorScope, firstReply), "recorded")
  assert.equal(await recordClauseActivity(pool, scope, secondReply), "recorded")
  assert.equal(await recordClauseActivity(pool, scope,
    { id: randomUUID(), noteId: ownerNote.id, kind: "reply", body: "An update to my own note." }), "recorded")

  await owner.goto(organisation)
  await owner.getByRole("link", { name: "Notifications", exact: true }).click()
  await owner.waitForURL(inbox)
  await unread(owner, 1).waitFor()
  const entries = owner.getByRole("region", { name: "Workspace activity", exact: true }).getByRole("listitem")
  assert.equal(await entries.count(), 1)
  await entries.getByText("Reply Editor replied to your note", { exact: true }).waitFor()
  assert.equal(await entries.getByText(firstReply.body, { exact: true }).count(), 0)
  await button(entries, "Mark read").click()
  await unread(owner, 0).waitFor()
  await owner.reload()
  await unread(owner, 0).waitFor()
  await button(entries, "Mark unread").click()
  await unread(owner, 1).waitFor()
  await entries.getByRole("link", { name: "Open discussion", exact: true }).click()
  await owner.waitForURL(`${contract}/notes#note-${ownerNote.id}`)
  await owner.getByText(firstReply.body, { exact: true }).waitFor()
  await owner.locator(`#note-${ownerNote.id}`).getByText(/· Open$/).waitFor()

  const otherOrganisation = await createOrganisation(pool, { ...scope, organisationId: randomUUID() }, "Other inbox company")
  assert(otherOrganisation)
  assert.equal((await listReplyNotifications(pool, { ...scope, organisationId: otherOrganisation.id })).unread, 0)
  const isolatedInbox = `${origin}/workspace/${otherOrganisation.id}/notifications`
  await owner.goto(inbox + "?project=" + projectId + "&type=reply")
  await unread(owner, 1).waitFor()
  await owner.getByText("Switch organisation", { exact: true }).click()
  const switcher = owner.getByRole("navigation", { name: "Switch organisation", exact: true })
  const company = switcher.getByRole("link", { name: "Other inbox company", exact: true })
  assert.equal(new URL(await company.getAttribute("href"), origin).href, isolatedInbox)
  await company.click()
  await owner.waitForURL(isolatedInbox)
  await unread(owner, 0).waitFor()
  assert.equal(await entries.getByText(/Synthetic notification contract/).count(), 0)
  await owner.getByText("Switch organisation", { exact: true }).click()
  await switcher.getByRole("link", { name: "Browser Fixture Studio", exact: true }).click()
  await owner.waitForURL(inbox)
  await unread(owner, 1).waitFor()
  assert.equal((await editor.request.get(isolatedInbox)).status(), 404)
  assert.equal(await setReplyNotificationRead(pool, editorScope,
    { projectId, contractId, noteId: ownerNote.id, activityId: firstReply.id }, true), false)

  const second = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, second, second.projectId, "Second reply project"))
  const secondProject = organisation + "/projects/" + second.projectId
  assert(await createContract(pool, second, "Other synthetic discussion"))
  const secondDraft = await readContract(pool, second)
  const secondNote = { ...ownerNote, id: randomUUID(), clause: secondDraft.draft.order[0] }
  assert(await createClauseNote(pool, second, secondNote))
  await owner.goto(secondProject + "/people")
  await editor.goto(await createInvitationLink(owner, colleague))
  await button(editor, "Accept invitation").click()
  await editor.waitForURL(secondProject)
  for (let index = 0; index < 25; index++) {
    assert.equal(await recordClauseActivity(pool, editorScope, { ...firstReply, id: randomUUID() }), "recorded")
  }
  assert.equal(await recordClauseActivity(pool, { ...second, actorId: editorScope.actorId }, {
    id: randomUUID(), noteId: secondNote.id, kind: "reply", body: "A private reply in the other project.",
  }), "recorded")

  await owner.goto(inbox)
  await unread(owner, 27).waitFor()
  await owner.getByLabel("Project", { exact: true }).selectOption(projectId)
  await owner.getByLabel("Status", { exact: true }).selectOption("unread")
  await owner.getByLabel("Priority", { exact: true }).selectOption("routine")
  await owner.getByLabel("Type", { exact: true }).selectOption("reply")
  await button(owner, "Filter notifications").click()
  const scopeUrl = inbox + "?project=" + projectId + "&view=unread&priority=routine&type=reply"
  await owner.waitForURL(scopeUrl)
  await unread(owner, 26).waitFor()
  assert.equal(await entries.count(), 25)
  assert.equal(await entries.getByText(/Other synthetic discussion/).count(), 0)
  const older = owner.getByRole("link", { name: "Older notifications", exact: true })
  const olderUrl = new URL(await older.getAttribute("href"), inbox)
  const cursor = olderUrl.searchParams.get("before")
  assert(cursor?.length > 100)
  for (const [name, value] of Object.entries({ project: projectId, view: "unread", priority: "routine", type: "reply" })) {
    assert.equal(olderUrl.searchParams.get(name), value)
  }
  assert.equal((await owner.request.get(inbox + "?before=invalid")).status(), 404)
  assert.equal(await recordClauseActivity(pool, editorScope, { ...firstReply, id: randomUUID() }), "recorded")
  await older.click()
  await owner.waitForURL(olderUrl.href)
  await unread(owner, 27).waitFor()
  assert.equal(await entries.count(), 1)
  assert.equal(await older.count(), 0)
  assert.equal(await entries.getByText(/Other synthetic discussion/).count(), 0)
  const newest = owner.getByRole("link", { name: "Newest notifications", exact: true })
  await newest.click()
  await owner.waitForURL(url => !url.searchParams.has("before"))
  await older.waitFor()
  await unread(owner, 27).waitFor()
  assert.equal(await entries.count(), 25)
  await owner.goto(olderUrl.href)
  await button(entries, "Mark read").click()
  await unread(owner, 26).waitFor()
  await owner.getByText("There are no more notifications in this view.", { exact: true }).waitFor()
  await button(owner, "Mark all read").click()
  await unread(owner, 0).waitFor()
  await newest.click()
  await owner.getByText("No unread notifications.", { exact: true }).waitFor()
  assert.equal(await markReplyNotificationsRead(pool, scope, projectId), 0)

  await owner.goto(inbox + "?view=unread")
  await unread(owner, 1).waitFor()
  await entries.getByText(/Other synthetic discussion/).waitFor()
  assert.equal(await entries.count(), 1)
  assert.equal(await recordClauseActivity(pool, editorScope, { ...firstReply, id: randomUUID() }), "recorded")
  await owner.goto(scopeUrl)
  await unread(owner, 1).waitFor()
  assert.equal(await entries.count(), 1)
  assert.equal((await owner.request.get(inbox + "?project=" + randomUUID())).status(), 404)
  await editor.goto(inbox)
  await unread(editor, 1).waitFor()
  await editor.getByText("Browser Owner replied to your note", { exact: true }).waitFor()
  await button(editor, "Mark read").click()
  await unread(editor, 0).waitFor()
  await editor.getByRole("link", { name: "Open discussion", exact: true }).click()
  await editor.waitForURL(`${contract}/notes#note-${editorNote.id}`)
  await editor.getByText(secondReply.body, { exact: true }).waitFor()
  await owner.goto(project + "/people")
  await button(owner, "Remove access for Reply Editor").click()
  await button(owner, "Remove access for Reply Editor").waitFor({ state: "hidden" })
  const refreshedInbox = editor.waitForResponse(response => response.url() === inbox && response.request().isNavigationRequest())
  await editor.goBack()
  assert.equal((await refreshedInbox).status(), 200)
  await unread(editor, 0).waitFor()
  await editor.getByText("No notifications.", { exact: true }).waitFor()
  assert.equal(await editor.getByText("Browser Owner replied to your note", { exact: true }).count(), 0)
  assert.equal(await setReplyNotificationRead(pool, editorScope,
    { projectId, contractId, noteId: editorNote.id, activityId: secondReply.id }, false), false)
  assert.equal((await editor.request.get(contract + "/notes")).status(), 404)
  assert.equal((await editor.request.get(olderUrl.href)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
