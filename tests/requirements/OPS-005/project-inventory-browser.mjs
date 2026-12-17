// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck } from "../../../src/server/integrity-runs.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const projectId = randomUUID()
  const otherProjectId = randomUUID()
  const projectScope = { organisationId, projectId, actorId }
  const project = `${organisation}/projects/${projectId}`
  const settings = `${project}/settings`
  assert(await createProject(pool, projectScope, projectId, "Fictional retention project"))
  assert(await createProject(pool, projectScope, otherProjectId, "Separate inventory project"))
  assert(await createContract(pool, { ...projectScope, projectId: otherProjectId, contractId: randomUUID() }, "Other contract"))
  const summary = owner.getByRole("region", { name: "Data held in this project", exact: true })
  const expectCounts = async counts => {
    await summary.waitFor()
    assert.deepEqual(await summary.locator("dt").allTextContents(), [
      "Contracts", "Saved revisions", "Named snapshots", "Internal notes", "Stored integrity runs",
    ])
    assert.deepEqual(await summary.locator("dd").allTextContents(), counts)
  }
  await owner.goto(settings)
  await expectCounts(["0", "0", "0", "0", "0"])

  const contractId = randomUUID()
  const scope = { ...projectScope, contractId }
  assert(await createContract(pool, scope, "Synthetic inventory agreement"))
  const { draft } = await readContract(pool, scope)
  const clause = draft.order[0]
  draft.clauses[clause].content[0].content = [{ type: "text", text: "Fictional retained terms." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Inventory fixture" })
  assert(snapshot)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause, reason: "note", body: "Fictional note." }))
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, randomUUID(), integrityCheck.clauses))
  await owner.goto(`${project}/people`)
  const invitee = { email: "editor@example.test", name: "Inventory Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  assert.equal((await editor.request.get(`${project}/contracts/${contractId}`)).status(), 200)
  assert.equal((await editor.request.get(settings)).status(), 404)

  await owner.goto(settings)
  const savedCounts = ["1", "2", "1", "1", "1"]
  await expectCounts(savedCounts)
  await owner.getByRole("button", { name: "Archive project", exact: true }).click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  await expectCounts(savedCounts)
  await owner.getByRole("button", { name: "Restore project", exact: true }).click()
  await owner.getByText("Active", { exact: true }).waitFor()
  await expectCounts(savedCounts)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
