// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWorkspaceNotifications, setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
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
  assert(await createProject(pool, scope, scope.projectId, "Check notification project"))
  assert(await createContract(pool, scope, "Synthetic check notification agreement"))
  const snapshot = randomUUID()
  assert(await nameContractSnapshot(pool, scope, { id: snapshot, revision: 1, name: "Check notification snapshot" }))

  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { name: "Check Requester", email: "run-notification@example.test", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const requester = { ...scope, actorId: (await listProjectAccess(pool, scope))[0].id }
  const completed = randomUUID()
  const failed = randomUUID()
  assert(await enqueueIntegrityRun(pool, requester, snapshot, completed, integrityCheck.clauses))
  assert.equal((await listWorkspaceNotifications(pool, requester)).unread, 0)
  assert.equal(await processIntegrityRun(pool), true)
  assert(await enqueueIntegrityRun(pool, requester, snapshot, failed, integrityCheck.starter))
  const lease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 1)", [lease])).rows[0].run_id, failed)
  for (const expected of [true, false]) {
    const { rows } = await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS saved", [lease])
    assert.equal(rows[0].saved, expected)
  }
  assert.equal((await listWorkspaceNotifications(pool, scope)).unread, 0)
  assert.equal(await setWorkspaceNotificationRead(pool, scope, {
    source: "check", projectId: scope.projectId, contractId: scope.contractId, subjectId: snapshot, eventId: completed,
  }, true), false)

  const inbox = workspace + "/notifications"
  await editor.goto(inbox)
  await unread(editor, 2).waitFor()
  await editor.getByLabel("Type", { exact: true }).selectOption("check-completed")
  await button(editor, "Filter notifications").click()
  await editor.waitForURL(/type=check-completed$/)
  await unread(editor, 1).waitFor()
  await editor.getByText("Saved check completed", { exact: true }).waitFor()
  await button(editor, "Mark all read").click()
  await unread(editor, 0).waitFor()
  assert.equal((await listWorkspaceNotifications(pool, requester, { type: "check-failed" })).unread, 1)
  await editor.getByRole("link", { name: "Open check run", exact: true }).click()
  const report = `${project}/contracts/${scope.contractId}/checks?snapshot=${snapshot}`
  await editor.waitForURL(report + "#check-run-" + completed)
  await editor.locator("#check-run-" + completed).getByText("completed", { exact: true }).waitFor()

  await editor.goto(inbox + "?type=check-failed")
  await unread(editor, 1).waitFor()
  const outcome = editor.getByRole("listitem").filter({ hasText: "Saved check failed" })
  await button(outcome, "Mark read").click()
  await unread(editor, 0).waitFor()
  await button(outcome, "Mark unread").click()
  await unread(editor, 1).waitFor()
  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + colleague.name).click()
  await button(owner, "Remove access for " + colleague.name).waitFor({ state: "hidden" })
  assert.equal((await listWorkspaceNotifications(pool, requester)).unread, 0)
  assert.equal((await editor.request.get(report)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
