// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readComparisonRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const preview = page => page.getByRole("region", { name: "Clause rationale", exact: true })
const version = (page, first, last) => page.getByRole("heading", { name: "Revision " + first + " compared with " + last, exact: true })

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reviewer, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Fictional comparison project"))
  assert(await createContract(pool, scope, "Fictional clause comparison", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const comparison = (first, last) => contract + "/versions?compare=" + first + "&against=" + last
  const initial = await readContract(pool, scope)
  const clause = initial.draft.order[1]
  assert(clause)

  async function save(change) {
    const { draft, revision } = await readContract(pool, scope)
    const next = structuredClone(draft)
    change(next)
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision, draft: next })).status, "saved")
  }
  const wording = text => draft => {
    draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
  }
  await save(wording("Payment is due fourteen days after invoicing."))
  await save(wording("Payment is due thirty days after invoicing."))
  const first = {
    id: randomUUID(), replaces: null, clause, revision: 3, outcome: "change",
    reason: "The original note was incomplete.", sources: [],
  }
  assert.equal(await recordClauseRationale(pool, scope, first), "saved")
  const reason = "The parties agreed a monthly payment cycle."
  const newer = "The contract was later reopened for another negotiation."
  const source = { reference: "Payment meeting notes", note: "The supplier accepted monthly processing." }
  assert.equal(await recordClauseRationale(pool, scope, {
    ...first, id: randomUUID(), replaces: first.id, reason, sources: [source],
  }), "saved")
  await save(draft => { draft.order = [clause, ...draft.order.filter(id => id !== clause)] })
  await save(wording("Payment is due forty-five days after invoicing."))
  assert.equal(await recordClauseRationale(pool, scope, {
    ...first, id: randomUUID(), revision: 5, reason: newer,
  }), "saved")

  await owner.goto(comparison(4, 2))
  await version(owner, 4, 2).waitFor()
  const older = preview(owner)
  await older.getByRole("heading", { name: "Reason for the change in revision 3", exact: true }).waitFor()
  await older.getByText(reason, { exact: true }).waitFor()
  await older.getByText(source.reference, { exact: true }).waitFor()
  await older.getByText(source.note, { exact: true }).waitFor()
  assert.equal(await older.getByText(first.reason, { exact: true }).count(), 0)
  assert.equal(await older.getByText(newer, { exact: true }).count(), 0)
  await older.getByRole("link", { name: "Open clause rationale", exact: true }).click()
  await owner.getByRole("heading", { name: "Saved wording · Revision 3", exact: true }).waitFor()
  await owner.getByText("Payment is due thirty days after invoicing.", { exact: true }).waitFor()
  await owner.getByText(first.reason, { exact: true }).waitFor()

  await owner.goto(comparison(3, 4))
  await version(owner, 3, 4).waitFor()
  assert.equal(await preview(owner).count(), 0)
  await owner.goto(comparison(4, 5))
  await preview(owner).getByText(newer, { exact: true }).waitFor()

  await save(draft => {
    draft.order = draft.order.filter(id => id !== clause)
    delete draft.clauses[clause]
  })
  await owner.goto(comparison(5, 6))
  const removed = preview(owner)
  await removed.getByRole("heading", { name: "Reason for the change in revision 6", exact: true }).waitFor()
  await removed.getByText("This clause change has no recorded reason.", { exact: true }).waitFor()
  await removed.getByRole("link", { name: "Open clause rationale", exact: true }).click()
  await owner.getByRole("heading", { name: "Saved wording · Revision 5", exact: true }).waitFor()
  await owner.locator("p.clause-note-body").filter({ hasText: newer }).waitFor()

  await owner.goto(project + "/people")
  for (const [page, role] of [[reviewer, "reviewer"], [reader, "reader"]]) {
    const person = { name: "Comparison " + role, email: "comparison-" + role + "@example.test", role, password }
    await registerColleague(owner, page, person)
    await enrolFirstSession(page, { origin, ...person })
  }
  await reviewer.goto(comparison(2, 4))
  await preview(reviewer).getByText(reason, { exact: true }).waitFor()
  await reader.goto(comparison(2, 4))
  await version(reader, 2, 4).waitFor()
  await reader.getByText("Payment is due thirty days after invoicing.", { exact: true }).waitFor()
  assert.equal(await preview(reader).count(), 0)
  assert.equal(await reader.getByText(reason, { exact: true }).count(), 0)
  const readerGrant = (await listProjectAccess(pool, scope)).find(grant => grant.role === "reader")
  assert(readerGrant)
  const hidden = await readComparisonRationale(pool, { ...scope, actorId: readerGrant.id }, 2, 4, [clause])
  assert.equal(hidden.size, 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
