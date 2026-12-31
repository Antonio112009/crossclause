// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import {
  createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { resolveImpact, scanImpact } from "../../../src/server/memory-impact-sources.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const ref = ({ id, version }) => ({ id, version })
const address = ({ projectId, contractId }) => ({ projectId, contractId })
const clause = (text, parent, link) => {
  const content = [{ type: "text", text }]
  if (link) content.push({ type: "textVariable", attrs: referenceVariable(link, "the schedule") })
  return { type: "doc", ...(parent && { attrs: { parent } }), content: [{ type: "paragraph", content }] }
}
async function save(scope, clauses, base = 1) {
  const draft = { order: Object.keys(clauses), clauses }
  const result = await saveContract(pool, scope, { requestId: randomUUID(), draft, base })
  assert.equal(result.revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId }
  const clientId = randomUUID()
  const namesake = randomUUID()
  for (const id of [clientId, namesake]) assert(await createOrganisationClient(pool, owner, id, "Harbour"))
  async function create(name, client = clientId) {
    const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    assert(await createContract(pool, scope, name))
    assert(await linkProjectClient(pool, scope, client))
    return scope
  }
  const main = await create("Agreement")
  const schedule = await create("Schedule")
  const manual = await create("Manual")
  const other = await create("Other", namesake)
  await save(schedule, { services: clause("Insurance is required."), payment: clause("Due on delivery.", "services") })
  await save(other, { services: clause("Restricted insurance details.") })
  await save(manual, { services: clause("Plan for winter.") })
  const link = randomUUID()
  assert(await linkContractClause(pool, main, { ...schedule, id: link, clause: "services", revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  await save(main, { services: clause("Read the terms in ", null, link), payment: clause("Check invoices.") })
  const prior = { text: "Страховка оформлена.", kind: "confirmed", source: "Private broker note" }
  const remember = (fact, previous) => manageMemory(pool, main, { action: "remember", fact, ...(previous && { ref: ref(previous) }) })
  const [company] = (await remember({ ...prior, clientId: null })).facts
  const [old] = (await remember({ ...prior, clientId })).facts
  const target = row => ({ ...address(main), fact: ref(row) })
  const scan = (row, scope = owner) => withOrganisationRead(pool, scope, client => scanImpact(client, scope, target(row)))
  const first = await scan(old)
  assert.equal(first.status, "scanned")
  assert.equal(first.previous, undefined)
  assert.equal(first.agreements.length, 3)
  assert.equal((await scan(company)).agreements.length, 4)
  assert.deepEqual(await scan(old, { ...owner, actorId: randomUUID() }), { status: "denied" })
  for (const id of ["services", "payment"]) {
    assert.equal((await runContractTest(pool, main, "test", { action: "save", revision: 2, definition: {
      title: "Linked " + id, clause: id, role: "supplier", baseline: 2, expectation: "Check insurance.",
      facts: [{ ...prior, party: "client", memory: ref(old) }],
    } })).status, "saved")
  }
  await save(main, { services: clause("Read the terms in ", null, link) }, 2)
  const [fresh] = (await remember({ ...prior, clientId, kind: "unknown", text: "Новый срок оплаты." }, old)).facts
  assert.equal((await scan(old)).status, "memoryChanged")
  const next = await scan(fresh)
  assert.deepEqual(next.previous, old)
  assert.deepEqual(next.current, fresh)
  assert(!JSON.stringify(next).includes(other.contractId))
  const agreement = next.agreements.find(item => item.contractId === main.contractId)
  assert.deepEqual(agreement.missing, ["Linked payment"])
  assert.deepEqual(agreement.clauses[0].tests, ["Linked services"])
  assert.equal(agreement.revision, 3)
  assert(agreement.clauses[0].href.endsWith("?revision=3&clause=services"))
  const items = next.agreements.find(item => item.contractId === schedule.contractId).clauses
  assert.deepEqual(items.map(row => [row.number, row.terms]), [["1", ["insurance"]], ["1.1", ["fees", "payment"]]])
  assert.deepEqual(next.agreements.find(item => item.contractId === manual.contractId).clauses[0].terms, [])
  const root = { ...address(main), clause: "services", revision: 3 }
  const child = { ...address(schedule), clause: "services", revision: 2 }
  const request = { ...target(fresh), roots: [root], locale: "en-GB" }
  const resolve = (patch = {}, lock = false) => (lock ? withOrganisationWrite : withOrganisationRead)(pool, owner, client =>
    resolveImpact(client, owner, { ...request, ...patch }, lock))
  const policy = {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document", "deal"],
    projectIds: [main.projectId, schedule.projectId, other.projectId], maxBytes: 16384, retentionDays: 30,
    monthlyPence: 1000, runPence: 100,
  }
  assert.equal((await resolve()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 0, { ...policy, purposes: ["review"] }))
  assert.equal((await resolve()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 1, policy))
  assert.equal((await resolve({ roots: [root, root] })).status, "invalid")
  assert.equal((await resolve({ roots: [{ ...root, revision: 2 }] })).status, "stale")
  assert.equal((await resolve({ roots: [{ ...child, ...address(other) }] })).status, "denied")
  const context = await resolve()
  assert.equal(context.status, "ready")
  assert.equal(context.documents.length, 2)
  assert.deepEqual(context.passages.map(item => [item.key, item.root]), [["C1", true], ["C2", false]])
  assert.equal(context.passages[0].links[0].to, "C2")
  assert.equal((await resolve({}, true)).digest, context.digest)
  const double = await resolve({ roots: [root, child] })
  assert.deepEqual(double.passages.map(item => item.root), [true, true])
  assert.notEqual(double.digest, context.digest)
  const [{ associationId }] = await listProjectClientLinks(pool, schedule)
  assert(await unlinkProjectClient(pool, schedule, clientId, randomUUID(), associationId))
  assert.equal((await resolve()).status, "denied")
  assert(await linkProjectClient(pool, schedule, clientId))
  assert.notEqual((await resolve()).digest, context.digest)
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.notEqual((await resolve()).status, "ready")
  assert.equal((await scan(fresh)).agreements.length, 2)
} finally {
  await pool.end()
}
