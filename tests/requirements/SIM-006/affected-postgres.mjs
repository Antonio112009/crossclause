// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const transport = mock.method(globalThis, "fetch", async () => { throw Error("No remote calls expected") })
const text = text => ({ type: "text", text })
const body = (...content) => ({ type: "doc", content: [{ type: "paragraph", content }] })
const ref = ({ id, version }) => ({ id, version })
const save = async (scope, base, clauses) => {
  const draft = { order: Object.keys(clauses), clauses }
  const result = await saveContract(pool, scope, { base, draft, requestId: randomUUID() })
  assert.equal(result.revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const schedule = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  for (const contract of [scope, schedule]) {
    assert(await createProject(pool, contract, contract.projectId, "Test scope"))
    assert(await createContract(pool, contract, "Terms"))
  }
  const run = request => runContractTest(pool, scope, "synthetic-secret", request)
  const agreement = { services: body(text("See "), { type: "reference", attrs: { target: "payment" } }),
    payment: body(text("Refer to "), { type: "textVariable", attrs: referenceVariable(randomUUID(), "the schedule") }),
    acceptance: body(text("Inspect in seven days.")) }
  const due = days => ({ payment: body(text("Pay within " + days + " days.")) })
  await save(schedule, 1, due(14))
  const link = agreement.payment.content[0].content[1].attrs.id
  assert(await linkContractClause(pool, scope, { ...schedule, id: link, clause: "payment", revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  await save(scope, 1, agreement)
  const make = async clause => {
    const response = await run({ action: "save", revision: 2, definition: { title: clause, role: "supplier",
      clause, baseline: 2, expectation: "Avoid delays.",
      facts: [{ party: "client", kind: "confirmed", text: "The client has two approvers.", source: "" }] } })
    assert.equal(response.status, "saved")
    return ref(response.test)
  }
  const linked = await make("services")
  const independent = await make("acceptance")
  async function check(revision, expected) {
    const status = await run({ action: "impact", revision })
    assert.equal(status.status, "impact")
    const affected = status.tests.filter(test => test.reasons.length)
    assert.deepEqual(affected.map(test => test.id).sort(), expected.map(test => test.id).sort())
    assert(!JSON.stringify(status).includes("approvers"))
    return status.tests.find(test => test.id === linked.id)
  }
  const record = async (revision, stamp) => run({ action: "record", revision, test: linked, stamp })
  const original = await check(2, [])
  assert(!original.checked)
  assert.equal((await record(2, original.stamp)).status, "recorded")
  await save(schedule, 2, due(45))
  const change = await check(2, [linked])
  assert.deepEqual(change.reasons, ["wording"])
  assert.equal((await record(2, original.stamp)).status, "stale")
  assert.equal((await run({ action: "history", test: linked })).runs.length, 1)
  await save(schedule, 3, due(14))
  await check(2, [])
  await save(scope, 2, { definitions: body(text("Unrelated new heading.")), ...agreement })
  assert.equal((await run({ action: "impact", revision: 2 })).status, "stale")
  await check(3, [])
  await save(scope, 3, { ...agreement, acceptance: body(text("Inspect within 24 hours.")) })
  await check(4, [independent])
  await save(scope, 4, { ...agreement, services: body(text("No payment reference.")) })
  await check(5, [linked])
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert((await check(5, [linked])).reasons.includes("unavailable"))
  assert.equal(transport.mock.callCount(), 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
