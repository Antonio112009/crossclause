// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { changeOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { approveSnapshot, listSnapshotReviewRequests, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const status = page => page.getByText("Awaiting review", { exact: true })
const snapshotRow = (page, name) => page.locator(".snapshot-version").filter({ has: page.getByText(name, { exact: true }) })

try {
  const owner = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Internal review fixture")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Internal review fixture", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic review agreement"))
  const versions = project + "/contracts/" + scope.contractId + "/versions"
  const queueUrl = origin + "/workspace/" + organisationId + "/reviews"
  const homeUrl = origin + "/workspace"
  const first = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Review this first" })
  const alias = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Another name for the first revision" })
  assert(first && alias)
  await owner.goto(versions)
  await button(snapshotRow(owner, first.name), "Submit for review").click()
  await status(snapshotRow(owner, first.name)).waitFor({ timeout: 7500 })
  assert.equal(await status(owner).count(), 1)
  await snapshotRow(owner, first.name).getByText("You submitted this revision.", { exact: true }).waitFor()
  const alternate = snapshotRow(owner, alias.name)
  assert.equal(await button(alternate, "Submit for review").count(), 0)
  assert.equal(await alternate.getByRole("link", { name: "Review request for revision 1" }).getAttribute("href"),
    new URL(versions).pathname + "#snapshot-" + first.id)
  assert.deepEqual(await submitSnapshotForReview(pool, scope, alias.id), { snapshotId: first.id })
  const requests = await listSnapshotReviewRequests(pool, scope)
  assert.equal(requests.size, 1)
  assert.equal(requests.get(1).author, "Browser Owner")
  assert(requests.get(1).submittedAt instanceof Date)

  await owner.goto(homeUrl)
  await owner.getByRole("link", { name: "1 contract awaiting my review", exact: true }).waitFor()
  await owner.goto(queueUrl)
  await owner.getByRole("heading", { name: "Synthetic review agreement", exact: true }).waitFor()
  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "saved")
  await owner.goto(homeUrl)
  await owner.getByRole("link", { name: "1 contract awaiting my review", exact: true }).click()
  await owner.getByRole("heading", { name: "Contracts awaiting my review", exact: true }).waitFor()
  await owner.getByText("Submitted by you", { exact: false }).waitFor()
  await owner.getByRole("link", { name: "Revision 1 · " + first.name, exact: true }).click()
  await owner.waitForURL(versions + "#snapshot-" + first.id)
  await snapshotRow(owner, first.name).getByText("You submitted this revision.", { exact: true }).waitFor()

  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  const reviewerInfo = { email: "reviewer@example.test", name: "Fixture Reviewer", role: "reviewer", password }
  const readerInfo = { email: "reader@example.test", name: "Fixture Reader", role: "reader", password }
  for (const [page, colleague] of [[reviewer, reviewerInfo], [reader, readerInfo]]) {
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
    await page.goto(versions)
    await page.getByRole("heading", { name: "Named snapshots", exact: true }).waitFor()
    assert.equal(await button(page, "Submit for review").count(), 0)
  }
  await status(reviewer).waitFor()
  assert.equal(await status(reader).count(), 0)
  const access = await listProjectAccess(pool, scope)
  const readerId = access.find(person => person.email === readerInfo.email)?.id
  const reviewerId = access.find(person => person.email === reviewerInfo.email)?.id
  assert(readerId && reviewerId)
  assert.equal((await listSnapshotReviewRequests(pool, { ...scope, actorId: readerId })).size, 0)
  assert.equal(await submitSnapshotForReview(pool, { ...scope, actorId: reviewerId }, first.id), null)
  assert.equal(await submitSnapshotForReview(pool, { ...scope, actorId: readerId }, first.id), null)

  assert.equal((await reader.request.get(queueUrl)).status(), 404)
  await reviewer.goto(homeUrl)
  assert.equal(await reviewer.getByRole("link", { name: /awaiting my review/ }).count(), 0)
  await reviewer.goto(queueUrl)
  await reviewer.getByRole("heading", { name: "Synthetic review agreement", exact: true }).waitFor()
  assert.equal(await reviewer.getByText("Submitted by you", { exact: false }).count(), 0)
  await reviewer.getByRole("link", { name: "Revision 1 · " + first.name, exact: true }).click()
  await reviewer.waitForURL(versions + "#snapshot-" + first.id)

  const reason = "Add the agreed inspection period before resubmitting."
  const reviewerScope = { ...scope, actorId: reviewerId }
  assert.equal(await returnSnapshotForRevision(pool, { ...scope, actorId: readerId }, first.id, reason), "unavailable")
  const reviewerRow = snapshotRow(reviewer, first.name)
  await reviewerRow.getByText("Approve internally", { exact: true }).click()
  await reviewerRow.getByLabel("Reason for approving this snapshot", { exact: true }).fill("An incomplete revision.")
  await button(reviewerRow, "Approve snapshot").click()
  await reviewerRow.getByRole("alert").getByText(/Review the structural findings/).waitFor()
  assert.equal((await listSnapshotReviewRequests(pool, scope)).get(1).outcome, null)
  await reviewerRow.getByText("Return for revision", { exact: true }).click()
  await reviewerRow.getByLabel("Reason for returning this snapshot", { exact: true }).fill(reason)
  await button(reviewerRow, "Return snapshot").click()
  await reviewerRow.getByText("Returned for revision", { exact: true }).waitFor()
  await reviewerRow.getByText("Returned by Fixture Reviewer", { exact: false }).waitFor()
  await reviewerRow.getByText(reason, { exact: true }).waitFor()
  assert.equal(await returnSnapshotForRevision(pool, reviewerScope, first.id, reason), "saved")
  assert.equal(await returnSnapshotForRevision(pool, scope, first.id, "A competing decision."), "conflict")
  const reviewed = await listSnapshotReviewRequests(pool, scope)
  assert.equal(reviewed.get(1).reason, reason)
  await reviewer.goto(queueUrl)
  await reviewer.getByText("No contracts are awaiting your review.", { exact: true }).waitFor()
  await owner.goto(homeUrl)
  await owner.getByRole("link", { name: "3 open drafting questions", exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: /awaiting my review/ }).count(), 0)
  await reader.reload()
  assert.equal(await reader.getByText(reason, { exact: true }).count(), 0)

  const { draft } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "New working draft." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert.deepEqual(await listSnapshotReviewRequests(pool, scope), reviewed)
  const second = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Second draft" })
  const secondAlias = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Second draft alternate" })
  assert(second && secondAlias)
  const competing = await Promise.all([submitSnapshotForReview(pool, scope, second.id), submitSnapshotForReview(pool, scope, secondAlias.id)])
  assert.deepEqual(competing[0], competing[1])
  assert([second.id, secondAlias.id].includes(competing[0].snapshotId))
  assert.equal((await listSnapshotReviewRequests(pool, scope)).size, 2)
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.snapshot_review_request SET revision = 2 WHERE revision = 1
  `)), { code: "42501" })

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).status, "saved")
  const laterSnapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Another pending revision" })
  assert(laterSnapshot)
  assert(await submitSnapshotForReview(pool, scope, laterSnapshot.id))
  await owner.goto(homeUrl)
  await owner.getByRole("link", { name: "1 contract awaiting my review", exact: true }).waitFor()
  await reviewer.goto(queueUrl)
  const pending = reviewer.getByRole("heading", { name: "Synthetic review agreement", exact: true })
  await pending.waitFor()
  assert.equal(await pending.count(), 1)
  await reviewer.getByRole("link", { name: /Revision 2 · Second draft/ }).waitFor()
  await reviewer.getByRole("link", { name: "Revision 3 · " + laterSnapshot.name, exact: true }).waitFor()
  assert.equal(await reviewer.getByRole("link", { name: "Revision 1 · " + first.name, exact: true }).count(), 0)

  const differentProject = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, differentProject, differentProject.projectId, "Separate review project"))
  assert(await createContract(pool, differentProject, "Separate review agreement"))
  const privateSnapshot = await nameContractSnapshot(pool, differentProject, {
    id: randomUUID(), revision: 1, name: "Restricted project snapshot",
  })
  assert(privateSnapshot)
  assert(await submitSnapshotForReview(pool, differentProject, privateSnapshot.id))
  await owner.goto(homeUrl)
  await owner.getByRole("link", { name: "2 contracts awaiting my review", exact: true }).waitFor()
  await reviewer.goto(queueUrl)
  await pending.waitFor()
  assert.equal(await reviewer.getByRole("heading", { name: "Separate review agreement", exact: true }).count(), 0)
  assert.equal(await reviewer.getByText(privateSnapshot.name, { exact: false }).count(), 0)
  assert.equal(await returnSnapshotForRevision(pool, differentProject, privateSnapshot.id, "Use the updated scope."), "saved")

  const chosen = [second, secondAlias].find(item => item.id === competing[0].snapshotId)
  assert(chosen)
  const approvalReason = "The complete saved terms match the review request."
  assert.equal(await approveSnapshot(pool, { ...scope, actorId: readerId }, chosen.id, approvalReason), "unavailable")
  await reviewer.goto(versions + "#snapshot-" + chosen.id)
  const approval = snapshotRow(reviewer, chosen.name)
  await approval.getByText("Approve internally", { exact: true }).click()
  await approval.getByLabel("Reason for approving this snapshot", { exact: true }).fill(approvalReason)
  await button(approval, "Approve snapshot").click()
  await approval.getByText("Approved internally", { exact: true }).waitFor()
  await approval.getByText(approvalReason, { exact: true }).waitFor()
  await approval.getByText(/Approved by Fixture Reviewer/).waitFor()
  await approval.getByText("Integrity rules version 4", { exact: true }).waitFor()
  assert.equal(await approveSnapshot(pool, reviewerScope, chosen.id, approvalReason), "saved")
  assert.equal(await returnSnapshotForRevision(pool, scope, chosen.id, "A competing return."), "conflict")
  assert.equal((await listSnapshotReviewRequests(pool, scope)).get(3).outcome, null)
  await reviewer.goto(queueUrl)
  await reviewer.getByRole("link", { name: "Revision 3 · " + laterSnapshot.name, exact: true }).waitFor()
  assert.equal(await reviewer.getByRole("link", { name: /Revision 2 · Second draft/ }).count(), 0)

  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + reviewerInfo.name).click()
  await button(owner, "Remove access for " + reviewerInfo.name).waitFor({ state: "hidden" })
  assert.equal((await reviewer.request.get(versions)).status(), 404)
  const revokedQueue = await reviewer.request.get(queueUrl)
  if (revokedQueue.status() === 200) assert(!(await revokedQueue.text()).includes("Another pending revision"))
  else assert.equal(revokedQueue.status(), 404)
  assert.equal((await listSnapshotReviewRequests(pool, { ...scope, actorId: reviewerId })).size, 0)

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft })).status, "saved")
  const third = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Unsubmitted draft" })
  assert(third)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await owner.goto(queueUrl)
  await owner.getByText("No contracts are awaiting your review.", { exact: true }).waitFor()
  assert.equal(await submitSnapshotForReview(pool, scope, third.id), null)
  assert.equal(await returnSnapshotForRevision(pool, scope, competing[0].snapshotId, reason), "unavailable")
  await owner.goto(versions)
  await snapshotRow(owner, first.name).getByText("Returned for revision", { exact: true }).waitFor()
  await snapshotRow(owner, chosen.name).getByText("Approved internally", { exact: true }).waitFor()
  await snapshotRow(owner, first.name).getByText(reason, { exact: true }).waitFor()
  assert.equal(await button(owner, "Submit for review").count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
