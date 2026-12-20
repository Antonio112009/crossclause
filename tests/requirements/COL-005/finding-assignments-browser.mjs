// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityAssignment, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { listWorkspaceNotifications, setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const unread = (page, count) => page.getByRole("status").filter({ hasText: new RegExp("^" + count + " unread$") })
const noNotifications = page => page.getByText("No notifications.", { exact: true })

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, reviewer, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
  }
  assert(await createProject(pool, scope, scope.projectId, "Fictional finding assignments"))
  assert(await createContract(pool, scope, "Fictional assigned agreement"))
  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  for (const [page, role] of [[reviewer, "reviewer"], [editor, "editor"]]) {
    const person = { name: "Assigned " + role, email: role + "@example.test", role, password }
    await registerColleague(owner, page, person)
    await enrolFirstSession(page, { origin, ...person })
  }
  const colleagues = await listProjectAccess(pool, scope)
  const reviewerGrant = colleagues.find(person => person.role === "reviewer")
  const editorGrant = colleagues.find(person => person.role === "editor")
  assert(reviewerGrant && editorGrant)
  const reviewerScope = { ...scope, actorId: reviewerGrant.id }
  const editorScope = { ...scope, actorId: editorGrant.id }
  const notificationScope = { projectId: scope.projectId, type: "finding-assignment", priority: "attention" }
  const inbox = workspace + "/notifications?type=finding-assignment&priority=attention&project=" + scope.projectId
  const list = (actor, filter = notificationScope) => listWorkspaceNotifications(pool, actor, filter)

  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Original named review" })
  const alias = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Later snapshot alias" })
  assert(snapshot && alias)
  const rulesVersion = 2
  const report = () => readSnapshotIntegrity(pool, scope, snapshot.id, { rulesVersion })
  const [finding] = (await report()).findings
  assert(finding)
  const reason = "The parties should confirm the introductory wording."
  assert.equal(await recordIntegrityDecision(pool, scope, {
    id: randomUUID(), snapshotId: snapshot.id, finding: finding.id, replaces: null, outcome: "confirmed", reason, rulesVersion,
  }), "saved")

  let replaces = null
  async function assign(assigneeId) {
    const input = { id: randomUUID(), snapshotId: alias.id, finding: finding.id, replaces, assigneeId, rulesVersion }
    assert.equal(await recordIntegrityAssignment(pool, scope, input), "saved")
    replaces = input.id
    return input
  }

  await assign(scope.actorId)
  assert.equal((await list(scope)).notifications.length, 0)
  const change = await assign(reviewerScope.actorId)
  const initial = await list(reviewerScope)
  assert.equal(initial.unread, 1)
  assert.equal(initial.notifications.length, 1)
  const [event] = initial.notifications
  const { projectId, contractId, subjectId, eventId, source } = event
  const key = { projectId, contractId, subjectId, eventId, source }
  assert.equal(subjectId, snapshot.id)
  assert.equal(source, "finding")
  assert.equal(event.type, "finding-assignment")
  assert.deepEqual(event.findingReference, { finding: finding.id, rules: rulesVersion })
  assert.equal(await recordIntegrityAssignment(pool, scope, change), "saved")
  await assign(reviewerScope.actorId)
  assert.deepEqual((await list(reviewerScope)).notifications.map(item => item.eventId), [eventId])
  assert.equal((await list(editorScope)).notifications.length, 0)
  assert.equal((await list(reviewerScope, { ...notificationScope, priority: "routine" })).unread, 0)
  assert.equal(await setWorkspaceNotificationRead(pool, editorScope, key, true), false)
  assert.equal(await setWorkspaceNotificationRead(pool, reviewerScope, { ...key, subjectId: alias.id }, true), false)

  await reviewer.goto(inbox)
  await unread(reviewer, 1).waitFor()
  await reviewer.getByText(event.author + " assigned you a finding.", { exact: true }).waitFor()
  const open = reviewer.getByRole("link", { name: "Open assigned finding", exact: true })
  const href = new URL(await open.getAttribute("href"), origin)
  assert.equal(href.searchParams.get("rules"), String(rulesVersion))
  assert.equal(href.searchParams.get("snapshot"), snapshot.id)
  assert.equal(decodeURIComponent(href.hash), "#finding-" + finding.id)
  await open.click()
  await reviewer.waitForURL(href.href)
  const destination = reviewer.locator("[id=" + JSON.stringify("finding-" + finding.id) + "]")
  await destination.getByText("Assigned to Assigned reviewer", { exact: true }).waitFor()
  await destination.getByText(reason, { exact: true }).waitFor()

  await reviewer.goto(inbox)
  await button(reviewer, "Mark read").click()
  await unread(reviewer, 0).waitFor()
  assert.equal((await list(reviewerScope, { ...notificationScope, unreadOnly: true })).notifications.length, 0)
  await button(reviewer, "Mark unread").click()
  await unread(reviewer, 1).waitFor()
  await button(reviewer, "Mark all read").click()
  await unread(reviewer, 0).waitFor()
  const acknowledged = await report()
  assert.equal(acknowledged.assignments.get(finding.id)[0].id, replaces)
  assert.equal(acknowledged.decisions.get(finding.id)[0].reason, reason)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await reviewer.reload()
  await noNotifications(reviewer).waitFor()
  assert.equal(await setWorkspaceNotificationRead(pool, reviewerScope, key, false), false)
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")
  assert.equal((await list(reviewerScope)).notifications[0].read, true)

  await assign(editorScope.actorId)
  assert.equal((await list(reviewerScope)).notifications.length, 0)
  assert.equal((await list(editorScope)).unread, 1)
  await assign(null)
  assert.equal((await list(editorScope)).notifications.length, 0)
  await assign(editorScope.actorId)
  const reassigned = await list(editorScope)
  assert.equal(reassigned.unread, 1)
  assert.notEqual(reassigned.notifications[0].eventId, eventId)
  assert(await revokeProjectAccess(pool, scope, editorScope.actorId, editorGrant.grantVersion))
  assert.equal((await list(editorScope)).notifications.length, 0)
  assert.equal(await setWorkspaceNotificationRead(pool, editorScope, {
    ...key, eventId: reassigned.notifications[0].eventId,
  }, true), false)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
