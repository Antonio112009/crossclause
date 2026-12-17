// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createProject } from "../../../src/server/projects.ts"
import { recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { approveSnapshot, listSnapshotReviewRequests, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const reason = "Proceed with the recorded exception for the optional clause."

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for approval exceptions"))
  assert(await createContract(pool, scope, "Synthetic optional clause"))
  const first = await readContract(pool, scope)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: first.revision, name: "Review exceptions" })
  assert(snapshot)
  assert(await submitSnapshotForReview(pool, scope, snapshot.id))
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, reason), "findings")
  const finding = first.draft.order[0] + ":empty-clause"
  const input = {
    snapshotId: snapshot.id, finding, outcome: "risk-accepted", reason: "The optional heading may be omitted.",
  }
  const firstDecision = randomUUID()
  assert.equal(await recordIntegrityDecision(pool, scope, { ...input, id: firstDecision, replaces: null,
    reason: "Initial review recorded the risk." }), "saved")
  const reopened = randomUUID()
  assert.equal(await recordIntegrityDecision(pool, scope, { ...input, id: reopened, replaces: firstDecision,
    outcome: "reopened", reason: "Review whether the clause is optional." }), "saved")
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, reason), "findings")
  const accepted = randomUUID()
  assert.equal(await recordIntegrityDecision(pool, scope, { ...input, id: accepted, replaces: reopened }), "saved")

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract + "/versions#snapshot-" + snapshot.id)
  const row = page.locator("#snapshot-" + snapshot.id)
  await row.getByText("Approve internally", { exact: true }).click()
  await row.getByLabel("Reason for approving this snapshot", { exact: true }).fill(reason)
  await button(row, "Approve snapshot").click()
  await row.getByText("Approved internally", { exact: true }).waitFor()
  await row.getByText("Accepted risks at approval (1)", { exact: true }).click()
  await row.getByRole("link", { name: /^Empty clause/ }).click()
  await page.waitForURL(/\/checks\?snapshot=.*#finding-/)
  await page.getByText(input.reason, { exact: true }).waitFor()

  assert.equal(await recordIntegrityDecision(pool, scope, { ...input, id: randomUUID(), replaces: accepted,
    outcome: "reopened", reason: "Record the matter again after approval." }), "saved")
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, reason), "saved")
  const approved = (await listSnapshotReviewRequests(pool, scope)).get(first.revision)
  assert.equal(approved.outcome, "approved")
  assert.deepEqual(approved.exceptions.map(({ finding, decision }) => ({ finding, decision })), [
    { finding, decision: accepted },
  ])

  const critical = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, critical, "Synthetic unresolved reference"))
  const initial = await readContract(pool, critical)
  const clause = initial.draft.order[0]
  initial.draft.clauses[clause].content = [{ type: "paragraph", content: [
    { type: "reference", attrs: { target: "clause-" + randomUUID() } },
  ] }]
  const save = await saveContract(pool, critical, { requestId: randomUUID(), base: 1, draft: initial.draft })
  assert.equal(save.status, "saved")
  const blocked = await nameContractSnapshot(pool, critical, { id: randomUUID(), name: "Broken reference", revision: save.revision })
  assert(await submitSnapshotForReview(pool, critical, blocked.id))
  assert.equal(await recordIntegrityDecision(pool, critical, {
    ...input, id: randomUUID(), replaces: null, snapshotId: blocked.id, finding: clause + ":broken-reference",
  }), "saved")
  assert.equal(await approveSnapshot(pool, critical, blocked.id, reason), "findings")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
