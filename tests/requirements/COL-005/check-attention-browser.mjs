// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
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
  assert(await createProject(pool, scope, scope.projectId, "Synthetic check attention project"))
  assert(await createContract(pool, scope, "Synthetic structural findings agreement"))
  const ordinary = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Ordinary completed check" })
  const { draft } = await readContract(pool, scope)
  const absentClause = "clause-" + randomUUID()
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [
    { type: "text", text: "See " }, { type: "reference", attrs: { target: absentClause } },
  ] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  const flagged = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Check with a broken link" })
  assert(ordinary && flagged)

  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { name: "Synthetic Check Editor", email: "attention-check@example.test", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const requester = { ...scope, actorId: (await listProjectAccess(pool, scope))[0].id }
  const ordinaryRun = randomUUID()
  const flaggedRun = randomUUID()
  assert(await enqueueIntegrityRun(pool, requester, ordinary.id, ordinaryRun, integrityCheck.clauses))
  assert(await enqueueIntegrityRun(pool, requester, flagged.id, flaggedRun, integrityCheck.clauses))
  assert.equal(await processIntegrityRun(pool), true)
  assert.equal(await processIntegrityRun(pool), true)

  const inbox = await listWorkspaceNotifications(pool, requester)
  assert.equal(inbox.unread, 2)
  const attention = await listWorkspaceNotifications(pool, requester, { priority: "attention" })
  assert.equal(attention.unread, 1)
  const [notice] = attention.notifications
  assert.equal(notice.type, "check-action-required")
  assert.equal(notice.eventId, flaggedRun)
  assert.equal(notice.actionCount, 1)
  const routine = await listWorkspaceNotifications(pool, requester, { priority: "routine" })
  assert.equal(routine.notifications[0].eventId, ordinaryRun)
  assert.equal((await listWorkspaceNotifications(pool, scope)).unread, 0)
  const key = { projectId: scope.projectId, contractId: scope.contractId, source: "check", subjectId: flagged.id, eventId: flaggedRun }
  assert.equal(await setWorkspaceNotificationRead(pool, scope, key, true), false)

  await editor.goto(workspace + "/notifications?type=check-action-required&priority=attention")
  await unread(editor, 1).waitFor()
  const item = editor.getByRole("listitem").filter({ hasText: "Saved check found one issue requiring action." })
  await item.getByText("Review the affected clauses before seeking approval.", { exact: true }).waitFor()
  const fixed = project + "/contracts/" + scope.contractId + "/checks?snapshot=" + flagged.id + "#check-run-" + flaggedRun
  assert.equal(new URL(await item.getByRole("link", { name: "Open check run", exact: true }).getAttribute("href"), origin).href, fixed)
  await button(editor, "Mark all read").click()
  await unread(editor, 0).waitFor()
  assert.equal((await listWorkspaceNotifications(pool, requester, { priority: "routine" })).unread, 1)
  const [run] = await listIntegrityRuns(pool, requester, flagged.id)
  assert.equal(run.status, "completed")
  assert.equal(run.result.findings[0].severity, "action")
  await item.getByRole("link", { name: "Open check run", exact: true }).click()
  await editor.waitForURL(fixed)
  await editor.locator("#check-run-" + flaggedRun).getByText("completed", { exact: true }).waitFor()
  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + colleague.name).click()
  await button(owner, "Remove access for " + colleague.name).waitFor({ state: "hidden" })
  assert.equal((await listWorkspaceNotifications(pool, requester)).unread, 0)
  assert.equal((await editor.request.get(fixed)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
