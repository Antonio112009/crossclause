// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { saveContract } from "../../../src/server/contracts.ts"
import { searchWorkspace } from "../../../src/server/workspace-search.ts"

const [phase, projectId, contractId, organisationId, actorId, otherOrganisationId, otherActorId] = process.argv.slice(2)
assert(["seed", "archived", "purged", "restored"].includes(phase))
const target = { projectId, contractId, organisationId, actorId }
const independent = { projectId, contractId, organisationId: otherOrganisationId, actorId: otherActorId }
const query = { text: "purge checkpoint phrase", phrase: true }
const targetText = "assigned to the archived project"
const independentText = "kept in the separate organisation"
const pool = new Pool()

function search(scope, includeArchived) {
  return searchWorkspace(pool, scope, null, query, null, null, null, includeArchived)
}

async function seed(scope, detail) {
  const clause = `clause-${randomUUID()}`
  const draft = { order: [clause], clauses: {
    [clause]: { type: "doc", attrs: { title: "Synthetic terms for the retention exercise" },
      content: [{ type: "paragraph", content: [{ type: "text", text: `Purge checkpoint phrase ${detail}.` }] }] },
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
}

function expectClause(hits, expected, archived) {
  assert.equal(hits.length, 1)
  const [hit] = hits
  assert.deepEqual([hit.kind, hit.projectId, hit.contractId, hit.revision, hit.archived], ["clause", projectId, contractId, 2, archived])
  assert.match(hit.snippet, /purge checkpoint phrase/i)
  assert(hit.snippet.includes(expected), `Expected scoped text in snippet ${JSON.stringify(hit.snippet)}`)
}

try {
  if (phase === "seed") {
    await seed(target, targetText)
    await seed(independent, independentText)
    expectClause(await search(target, false), targetText, false)
  } else {
    assert.deepEqual(await search(target, false), [])
    const hits = await search(target, true)
    if (phase === "archived") expectClause(hits, targetText, true)
    else assert.deepEqual(hits, [])
  }
  expectClause(await search(independent, true), independentText, false)
} finally {
  await pool.end()
}
