// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { createContract, listContractRevisions, listContracts, readContract, saveContract } from "../../src/server/contracts.ts"

test("DOC-001 DOC-003 project drafts open at their saved revision and reject conflicting writes", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())
  const owner = {
    actorId: "10000000-0000-4000-8000-000000000001",
    organisationId: "20000000-0000-4000-8000-000000000001",
    projectId: "30000000-0000-4000-8000-000000000001",
    contractId: randomUUID(),
  }
  const reader = { ...owner, actorId: "10000000-0000-4000-8000-000000000012" }
  const otherOrganisation = { ...owner, organisationId: "20000000-0000-4000-8000-000000000002" }
  const summary = { id: owner.contractId, title: "Test services agreement" }
  assert.equal(await createContract(pool, reader, summary.title), null)
  assert.equal(await createContract(pool, otherOrganisation, summary.title), null)
  const created = await Promise.all([createContract(pool, owner, summary.title), createContract(pool, owner, summary.title)])
  assert.deepEqual(created, [summary, summary])
  assert.deepEqual(await listContracts(pool, owner), [summary])
  assert.deepEqual(await listContracts(pool, otherOrganisation), [])
  assert.equal(await readContract(pool, otherOrganisation), null)
  assert.equal((await readContract(pool, reader)).canEdit, false)

  const initial = await readContract(pool, owner)
  assert.equal(initial.revision, 1)
  assert.equal(initial.canEdit, true)
  const edit = text => {
    const draft = structuredClone(initial.draft)
    draft.clauses[draft.order[0]].content[0].content = [{ type: "text", text }]
    return { requestId: randomUUID(), base: 1, draft }
  }
  const first = edit("Fourteen days")
  const second = edit("Thirty days")
  assert.deepEqual(await saveContract(pool, reader, first), { status: "unavailable" })
  const results = await Promise.all([saveContract(pool, owner, first), saveContract(pool, owner, second)])
  assert.deepEqual(results.map(result => result.status).sort(), ["conflict", "saved"])
  const winnerIndex = results.findIndex(result => result.status === "saved")
  const winner = [first, second][winnerIndex]
  assert.deepEqual(await saveContract(pool, owner, winner), results[winnerIndex])
  const saved = await readContract(pool, reader)
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.draft, winner.draft)
  assert.deepEqual((await listContractRevisions(pool, reader)).revisions.map(entry => entry.revision), [2, 1])
  assert.deepEqual((await listContractRevisions(pool, reader, 2)).revisions.map(entry => entry.revision), [1])
  assert.deepEqual((await listContractRevisions(pool, otherOrganisation)).revisions, [])
  assert.equal(await readContract(pool, otherOrganisation, 1), null)
  assert.deepEqual((await readContract(pool, reader, 1)).draft, initial.draft)

  for (let base = 2; base < 32; base++) {
    const result = await saveContract(pool, owner, { requestId: randomUUID(), base, draft: winner.draft })
    assert.equal(result.status, "saved")
  }
  const firstPage = await listContractRevisions(pool, reader)
  assert.equal(firstPage.revisions.length, 30)
  assert.equal(firstPage.revisions[0].revision, 32)
  assert.equal(firstPage.olderThan, 3)
  const olderPage = await listContractRevisions(pool, reader, firstPage.olderThan)
  assert.deepEqual(olderPage.revisions.map(entry => entry.revision), [2, 1])
  assert.equal(olderPage.olderThan, undefined)
})
