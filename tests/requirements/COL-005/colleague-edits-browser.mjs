// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractReviewDates, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWorkspaceNotifications, setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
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
const unread = (page, count) => page.getByRole("status").filter({ hasText: new RegExp(`^${count} unread$`) })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic colleague edits"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  await owner.goto(project + "/people")
  const colleague = { name: "Synthetic Creator", email: "grouped-edits@example.test", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const recipient = { ...scope, actorId: (await listProjectAccess(pool, scope))[0].id }
  assert(await createContract(pool, recipient, "Synthetic agreement for edit alerts"))

  const stale = await readContract(pool, scope)
  const draftWith = async (value, author = scope) => {
    const { draft } = await readContract(pool, author)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: value }] }]
    return draft
  }
  const created = await draftWith("Creator's own wording.", recipient)
  assert.equal((await saveContract(pool, recipient, { requestId: randomUUID(), base: 1, draft: created })).revision, 2)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: created })).revision, 3)
  assert.equal((await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: 3,
    dates: { execution: "2027-01-11", assessment: null } })).revision, 4)
  assert.equal((await listWorkspaceNotifications(pool, recipient)).unread, 0)

  async function timestamp(revision, at) {
    const changed = await admin.query(`UPDATE crossclause.contract_revision SET created_at = $5
      WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, $4)`,
    [scope.organisationId, scope.projectId, scope.contractId, revision, at])
    assert.equal(changed.rowCount, 1)
  }

  const first = { requestId: randomUUID(), base: 4, draft: await draftWith("First change by the owner.") }
  assert.equal((await saveContract(pool, scope, first)).revision, 5)
  await timestamp(5, "2026-12-17T14:01:00Z")
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 5, draft: await draftWith("Second change by the owner.") })).revision, 6)
  await timestamp(6, "2026-12-17T14:02:00Z")
  assert.equal((await saveContract(pool, scope, first)).revision, 5)
  assert.equal((await readContract(pool, scope)).revision, 6)

  const filter = { type: "colleague-edit", projectId: scope.projectId, priority: "routine" }
  const result = await listWorkspaceNotifications(pool, recipient, filter)
  assert.equal(result.unread, 1)
  assert.equal(result.notifications.length, 1)
  const [group] = result.notifications
  assert.deepEqual(group.editGroup, { revision: 6, count: 2 })
  assert.equal(group.at.toISOString(), "2026-12-17T14:01:00.000Z")
  const key = { projectId: scope.projectId, contractId: scope.contractId, source: "edit", subjectId: group.subjectId, eventId: group.eventId }
  assert.equal(await setWorkspaceNotificationRead(pool, scope, key, true, 6), false)
  assert.equal(await setWorkspaceNotificationRead(pool, recipient, key, true, 7), false)
  assert.equal((await listWorkspaceNotifications(pool, scope, filter)).unread, 0)
  assert.equal((await listWorkspaceNotifications(pool, recipient, { ...filter, priority: "attention" })).unread, 0)

  const inbox = workspace + "/notifications"
  await editor.goto(inbox + "?type=colleague-edit&priority=routine")
  await unread(editor, 1).waitFor()
  const visible = editor.getByRole("listitem").filter({ hasText: "Browser Owner saved 2 changes." })
  const fixed = await visible.getByRole("link", { name: "Open saved revision", exact: true }).getAttribute("href")
  assert.equal(new URL(fixed, origin).href, contract + "?revision=6")
  await button(visible, "Mark read").click()
  await unread(editor, 0).waitFor()

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 6, draft: await draftWith("Third change by the owner.") })).revision, 7)
  await timestamp(7, "2026-12-17T14:03:00Z")
  assert.equal(await setWorkspaceNotificationRead(pool, recipient, key, true, 6), true)
  const reopened = await listWorkspaceNotifications(pool, recipient, { ...filter, unreadOnly: true })
  assert.equal(reopened.unread, 1)
  assert.equal(reopened.notifications[0].eventId, group.eventId)
  assert.equal(reopened.notifications[0].at.toISOString(), group.at.toISOString())
  assert.deepEqual(reopened.notifications[0].editGroup, { revision: 7, count: 3 })
  await editor.goto(new URL(fixed, origin).href)
  await editor.getByTestId("canvas").getByText("Second change by the owner.", { exact: true }).waitFor()
  assert.equal(await editor.getByTestId("canvas").getByText("Third change by the owner.", { exact: true }).count(), 0)
  assert.deepEqual((await readContract(pool, scope, 1)).draft, stale.draft)

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 7, draft: await draftWith("New interval wording.") })).revision, 8)
  await timestamp(8, "2026-12-17T14:16:00Z")
  await editor.goto(inbox + `?type=colleague-edit&project=${scope.projectId}&priority=routine`)
  await unread(editor, 2).waitFor()
  const distinct = editor.getByRole("listitem").filter({ hasText: "Browser Owner saved one change." })
  await distinct.getByRole("link", { name: "Open saved revision", exact: true }).waitFor()
  await button(editor, "Mark all read").click()
  await unread(editor, 0).waitFor()
  await button(distinct, "Mark unread").click()
  await unread(editor, 1).waitFor()
  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + colleague.name).click()
  await button(owner, "Remove access for " + colleague.name).waitFor({ state: "hidden" })
  assert.deepEqual((await listWorkspaceNotifications(pool, recipient, filter)).notifications, [])
  assert.equal(await setWorkspaceNotificationRead(pool, recipient, key, true, 7), false)
  assert.equal((await editor.request.get(new URL(fixed, origin).href)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
