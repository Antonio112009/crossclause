// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { saveSnapshotDisplayLabel } from "../../../src/server/snapshot-display-labels.ts"
import { approveSnapshot, listProjectReviewHistory, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch({ channel: "chromium" })
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = { organisationId: new URL(owner.url()).pathname.split("/")[2], actorId }
  const scope = { ...organisation, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...organisation, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, organisation, scope.projectId, "Contract approvals"))
  assert(await createProject(pool, organisation, other.projectId, "Other approvals"))
  const projectUrl = `${owner.url()}/projects/${scope.projectId}`
  const otherUrl = `${owner.url()}/projects/${other.projectId}`
  const historyUrl = `${projectUrl}/settings/review-history`
  await owner.goto(projectUrl + "/people")
  const colleague = { email: "history-reviewer@example.test", name: "Snapshot Reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, colleague)
  await enrolFirstSession(reviewer, { origin, ...colleague })
  const reviewerId = (await listProjectAccess(pool, scope)).find(person => person.email === colleague.email)?.id
  assert(reviewerId)
  const reviewerScope = { ...scope, actorId: reviewerId }

  assert(await createContract(pool, scope, "Synthetic services agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  for (const id of draft.order) {
    draft.clauses[id].content = [{ type: "paragraph", content: [{ type: "text", text: "Private services wording." }] }]
  }
  const snapshots = new Map()
  for (let revision = 2; revision <= 27; revision++) {
    draft.clauses[draft.order[0]].content[0].content[0].text = `Private services wording for revision ${revision}.`
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision - 1, draft })).revision, revision)
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name: "Services review" })
    assert(snapshot)
    assert.deepEqual(await submitSnapshotForReview(pool, scope, snapshot.id), { snapshotId: snapshot.id })
    snapshots.set(revision, snapshot)
  }
  const approved = snapshots.get(2)
  const returned = snapshots.get(3)
  const approvalReason = "Private approval reason for the original snapshot."
  const returnReason = "Private return reason for the second snapshot."
  assert.deepEqual(await submitSnapshotForReview(pool, scope, approved.id), { snapshotId: approved.id })
  assert.equal(await approveSnapshot(pool, reviewerScope, approved.id, approvalReason), "saved")
  assert.equal(await returnSnapshotForRevision(pool, reviewerScope, returned.id, returnReason), "saved")
  assert.equal(await saveSnapshotDisplayLabel(pool, scope, {
    snapshotId: approved.id, requestId: randomUUID(), base: 0, label: "Renamed for filing",
  }), "saved")
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 27, draft })).revision, 28)

  assert(await createContract(pool, other, "Another contract"))
  const unrelated = await nameContractSnapshot(pool, other, { id: randomUUID(), revision: 1, name: "Other project submission" })
  assert(unrelated && await submitSnapshotForReview(pool, other, unrelated.id))
  const history = await listProjectReviewHistory(pool, scope)
  assert.deepEqual(history.entries.map(row => row.revision), Array.from({ length: 25 }, (_, offset) => 27 - offset))
  assert.deepEqual(history.next, { contractId: scope.contractId, revision: 3 })
  assert.equal(await listProjectReviewHistory(pool, reviewerScope), null)

  await owner.goto(projectUrl + "/settings")
  await owner.getByRole("link", { name: "Snapshot review history" }).click()
  await owner.waitForURL(historyUrl)
  const list = owner.getByRole("list", { name: "Snapshot review history" })
  const rows = list.getByRole("listitem")
  await rows.first().getByRole("link", { name: "Services review · Revision 27" }).waitFor()
  assert.equal(await rows.count(), 25)
  await rows.first().getByText("Awaiting review", { exact: true }).waitFor()
  await rows.last().getByText("Returned for revision", { exact: true }).waitFor()
  await rows.last().getByText(/Decision by Snapshot Reviewer/).waitFor()
  assert.equal(await rows.last().locator("time").count(), 2)
  assert.equal(await list.getByText(returnReason, { exact: true }).count(), 0)
  assert.equal(await list.getByText(/Other project submission|Private services wording/).count(), 0)

  const earlier = owner.getByRole("link", { name: "Earlier submissions", exact: true })
  const earlierUrl = new URL(await earlier.getAttribute("href"), origin)
  assert.equal((await reviewer.request.get(earlierUrl.toString())).status(), 404)
  assert.equal((await reviewer.request.get(historyUrl)).status(), 404)
  assert.equal((await owner.request.get(`${earlierUrl}&before=duplicate`)).status(), 404)
  const wrongPage = await owner.request.get(`${otherUrl}/settings/review-history${earlierUrl.search}`)
  assert.equal(wrongPage.status(), 200)
  const wrongPageText = await wrongPage.text()
  assert.match(wrongPageText, /No earlier submissions are available/)
  assert.doesNotMatch(wrongPageText, /Services review|Other project submission/)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await earlier.click()
  await list.getByText("Approved internally", { exact: true }).waitFor()
  assert.equal(await rows.count(), 1)
  await rows.first().getByText(/Submitted by Browser Owner/).waitFor()
  await rows.first().getByText(/Decision by Snapshot Reviewer/).waitFor()
  assert.equal(await list.getByText(approvalReason, { exact: true }).count(), 0)
  await owner.getByRole("link", { name: "Latest submissions", exact: true }).waitFor()
  await list.getByRole("link", { name: "Services review · Revision 2", exact: true }).click()
  const exactSnapshot = owner.locator(`#snapshot-${approved.id}`)
  await exactSnapshot.getByText(approvalReason, { exact: true }).waitFor()
  await exactSnapshot.locator(".organisation-title > strong").filter({ hasText: /^Renamed for filing$/ }).waitFor()
  assert.equal(new URL(owner.url()).hash, `#snapshot-${approved.id}`)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
