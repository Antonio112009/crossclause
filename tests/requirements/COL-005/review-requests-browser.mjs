// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })
const row = (page, contract) => page.getByRole("listitem").filter({ hasText: contract })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, editor, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const projectId = randomUUID()
  const privateProjectId = randomUUID()
  const project = `${organisation}/projects/${projectId}`
  const inbox = `${organisation}/notifications?project=${projectId}&type=review-request`
  const projectScope = { organisationId, projectId, actorId }
  assert(await createProject(pool, projectScope, projectId, "Fictional review project"))
  assert(await createProject(pool, projectScope, privateProjectId, "Unshared review project"))

  await owner.goto(`${project}/people`)
  const editorInfo = { name: "Submitting Editor", email: "submitting-editor@example.test", role: "editor", password }
  const reviewerInfo = { name: "Receiving Reviewer", email: "receiving-reviewer@example.test", role: "reviewer", password }
  for (const [page, colleague] of [[editor, editorInfo], [reviewer, reviewerInfo]]) {
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  const grants = await listProjectAccess(pool, projectScope)
  const editorId = grants.find(grant => grant.name === editorInfo.name).id
  const reviewerId = grants.find(grant => grant.name === reviewerInfo.name).id

  async function submit(title, authorId, targetProject) {
    const scope = { ...projectScope, projectId: targetProject, contractId: randomUUID() }
    assert(await createContract(pool, scope, title))
    const submitted = { ...scope, actorId: authorId }
    const snapshot = await nameContractSnapshot(pool, submitted, { id: randomUUID(), revision: 1, name: "Submitted terms" })
    assert(snapshot)
    assert.deepEqual(await submitSnapshotForReview(pool, submitted, snapshot.id), { snapshotId: snapshot.id })
    assert.deepEqual(await submitSnapshotForReview(pool, submitted, snapshot.id), { snapshotId: snapshot.id })
    return { scope, snapshot }
  }
  // These statements reach the receipt table directly, so only its own access rule can stop them.
  async function receipts(account, statement, values = []) {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query("SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)", [account, organisationId])
      return await client.query(statement, values)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  }
  const visible = async (account, contractId) => (await receipts(account,
    "SELECT recipient_id FROM crossclause.snapshot_review_receipt WHERE contract_id = $1", [contractId])).rows.map(item => item.recipient_id)
  const removed = async (account, contractId) => (await receipts(account,
    "DELETE FROM crossclause.snapshot_review_receipt WHERE contract_id = $1", [contractId])).rowCount
  const forge = (account, scope, recipient = account) => receipts(account, `
    INSERT INTO crossclause.snapshot_review_receipt (organisation_id, project_id, contract_id, revision, recipient_id)
    VALUES ($1, $2, $3, 1, $4)`, [organisationId, scope.projectId, scope.contractId, recipient])
  const denied = { code: "42501" }
  const sharedTitle = "Shared services agreement"
  const ownerTitle = "Owner's separate request"
  const privateTitle = "Restricted fictional request"
  const shared = await submit(sharedTitle, editorId, projectId)
  const own = await submit(ownerTitle, actorId, projectId)
  const restricted = await submit(privateTitle, actorId, privateProjectId)

  await owner.goto(inbox)
  await owner.getByRole("status").filter({ hasText: /^1 unread$/ }).waitFor()
  await row(owner, sharedTitle).getByText("Submitting Editor requested a snapshot review", { exact: true }).waitFor()
  assert.equal(await row(owner, ownerTitle).count(), 0)
  await button(row(owner, sharedTitle), "Mark read").click()
  await owner.getByRole("status").filter({ hasText: /^0 unread$/ }).waitFor()

  await editor.goto(inbox)
  await editor.getByText("No notifications.", { exact: true }).waitFor()
  await reviewer.goto(`${organisation}/notifications?type=review-request`)
  await reviewer.getByRole("status").filter({ hasText: /^2 unread$/ }).waitFor()
  assert.equal(await row(reviewer, privateTitle).count(), 0)
  await button(reviewer, "Mark all read").click()
  await reviewer.getByRole("status").filter({ hasText: /^0 unread$/ }).waitFor()
  await button(row(reviewer, sharedTitle), "Mark unread").click()
  await reviewer.getByRole("status").filter({ hasText: /^1 unread$/ }).waitFor()
  assert.deepEqual(await visible(actorId, shared.scope.contractId), [actorId])
  assert.deepEqual(await visible(reviewerId, shared.scope.contractId), [])
  assert.deepEqual(await visible(reviewerId, own.scope.contractId), [reviewerId])
  assert.deepEqual(await visible(actorId, own.scope.contractId), [])
  assert.equal(await removed(editorId, own.scope.contractId), 0)
  assert.equal((await forge(reviewerId, shared.scope)).rowCount, 1)
  await assert.rejects(forge(reviewerId, shared.scope, actorId), denied)
  await assert.rejects(forge(reviewerId, restricted.scope), denied)
  await assert.rejects(forge(editorId, shared.scope), denied)
  // Reading receipts must not plan the whole chain of review, snapshot and revision rules again.
  const { rows: [plan] } = await receipts(reviewerId, "EXPLAIN (FORMAT JSON) SELECT FROM crossclause.snapshot_review_receipt")
  assert(!JSON.stringify(plan).includes('"contract_revision"'))
  const deepLink = row(reviewer, sharedTitle).getByRole("link", { name: "Open review request", exact: true })
  assert.equal(new URL(await deepLink.getAttribute("href"), origin).href,
    `${project}/contracts/${shared.scope.contractId}/versions#snapshot-${shared.snapshot.id}`)
  await deepLink.click()
  await reviewer.locator(`#snapshot-${shared.snapshot.id}`).getByText("Awaiting review", { exact: true }).waitFor()

  assert.equal(await returnSnapshotForRevision(pool, shared.scope, shared.snapshot.id, "Check the deliverables."), "saved")
  await reviewer.goto(inbox)
  await row(reviewer, ownerTitle).waitFor()
  assert.equal(await row(reviewer, sharedTitle).count(), 0)
  const key = { projectId, contractId: shared.scope.contractId, subjectId: shared.snapshot.id, eventId: shared.snapshot.id, source: "review" }
  assert.equal(await setWorkspaceNotificationRead(pool, { organisationId, actorId: reviewerId }, key, true), false)
  assert.deepEqual(await visible(actorId, shared.scope.contractId), [])
  assert.equal(await removed(actorId, shared.scope.contractId), 0)
  await assert.rejects(forge(reviewerId, shared.scope), denied)
  assert.equal(await setProjectArchived(pool, projectScope, 1, true), "saved")
  assert.deepEqual(await visible(reviewerId, own.scope.contractId), [])
  assert.equal(await removed(reviewerId, own.scope.contractId), 0)
  await reviewer.reload()
  await reviewer.getByText("No notifications.", { exact: true }).waitFor()
  assert.equal(await setProjectArchived(pool, projectScope, 2, false), "saved")
  await reviewer.reload()
  await row(reviewer, ownerTitle).waitFor()
  await button(row(reviewer, ownerTitle), "Mark unread").waitFor()
  await owner.goto(`${project}/people`)
  await button(owner, `Remove access for ${reviewerInfo.name}`).click()
  await button(owner, `Remove access for ${reviewerInfo.name}`).waitFor({ state: "hidden" })
  await reviewer.goto(`${organisation}/notifications?type=review-request`)
  assert.equal(await row(reviewer, ownerTitle).count(), 0)
  assert.deepEqual(await visible(reviewerId, own.scope.contractId), [])
  assert.equal(await removed(reviewerId, own.scope.contractId), 0)
  await assert.rejects(forge(reviewerId, own.scope), denied)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
