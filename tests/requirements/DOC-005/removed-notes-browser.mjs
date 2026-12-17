// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { approveSnapshot, listSnapshotReviewRequests, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const org = owner.url()
  const organisationId = new URL(org).pathname.split("/")[2]
  const scope = { organisationId, projectId: randomUUID(), contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic removed note review"))
  assert(await createContract(pool, scope, "Synthetic note anchor agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  draft.order.forEach((id, index) => {
    draft.clauses[id].content = [{ type: "paragraph", content: [{ type: "text", text: `Agreed synthetic wording for section ${index + 1}.` }] }]
  })
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).revision, 2)
  const [removed, retained] = draft.order
  const original = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Before removal" })
  const privateText = "Private reasoning about the original synthetic clause."
  const note = await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: removed,
    reason: "client", body: privateText, range: { from: 1, to: 7 } })
  assert(note)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: retained,
    reason: "partner", body: "This clause stays in the saved draft." }))
  const changed = structuredClone(draft)
  changed.order.shift()
  delete changed.clauses[removed]
  assert.equal((await saveContract(pool, scope, { base: 2, requestId: randomUUID(), draft: changed })).revision, 3)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "With clause removed" })
  assert(snapshot && original)

  const project = org + `/projects/${scope.projectId}`
  const href = project + `/contracts/${scope.contractId}`
  const review = href + `/checks?snapshot=${snapshot.id}`
  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  const collaborators = [
    [reviewer, { email: "orphan-reviewer@example.test", name: "Synthetic reviewer", role: "reviewer", password }],
    [reader, { email: "orphan-reader@example.test", name: "Synthetic reader", role: "reader", password }],
  ]
  for (const [page, colleague] of collaborators) {
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  const access = await listProjectAccess(pool, scope)
  const reviewerId = access.find(person => person.role === "reviewer")?.id
  assert(reviewerId)
  assert(await submitSnapshotForReview(pool, scope, original.id))
  assert.equal(await approveSnapshot(pool, { ...scope, actorId: reviewerId }, original.id, "The original agreed scope is complete."), "saved")
  assert.equal((await saveContract(pool, scope, { base: 3, requestId: randomUUID(), draft })).revision, 4)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 4, clause: removed,
    reason: "legal", body: "This note only belongs to the later restored clause." }))
  const statuses = await listSnapshotReviewRequests(pool, scope)
  assert.equal(statuses.get(2).outcome, "approved")
  assert.equal(statuses.has(4), false)
  await reviewer.goto(review)
  const list = reviewer.getByRole("region", { name: "Notes on clauses missing from this revision", exact: true })
  await list.getByText("Check with client", { exact: true }).waitFor()
  assert.equal(await list.getByRole("listitem").count(), 1)
  assert.equal(await reviewer.getByText(privateText, { exact: true }).count(), 0)
  const originalClause = list.getByRole("link", { name: "Original clause", exact: true })
  assert.equal(await originalClause.getAttribute("href"), new URL(href).pathname + `?revision=2&clause=${removed}&note=${note.id}`)
  await list.getByRole("link", { name: "Open discussion", exact: true }).click()
  await reviewer.waitForURL(href + `/notes#note-${note.id}`)
  await reviewer.getByText(privateText, { exact: true }).waitFor()
  await reviewer.goto(href + `/checks?snapshot=${original.id}`)
  assert.equal(await list.count(), 0)
  assert.equal((await reader.request.get(review)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
