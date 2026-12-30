// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { extractMemory } from "../../../src/server/memory-extraction.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const company = { kind: "confirmed", text: "We have no insurance.", source: "Private board report" }
const message = "We now have insurance. The client might request an extension."
const conflict = { party: "company", kind: "confirmed", text: "We now have insurance.", quote: "We now have insurance.",
  reason: "Previously no cover was in place.", scope: "standing", relation: "conflict", matches: ["M1"] }
const tentative = { party: "client", kind: "hypothetical", text: "The client might request an extension.",
  quote: "The client might request an extension.", reason: "A request is still uncertain.", scope: "deal", relation: "new", matches: [] }
const calls = []
let duringCall
let answer = { suggestions: [conflict, tentative] }
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  calls.push(JSON.parse(await new Request(url, options).text()))
  await duringCall?.()
  return Response.json({ status: "completed", model: "gpt-6.3-astra", usage: { input_tokens: 120, output_tokens: 120 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const secret = "synthetic-secret"
  assert(await createProject(pool, scope, scope.projectId, "Private studio"))
  assert(await createContract(pool, scope, "Private agreement"))
  const clientId = randomUUID()
  const other = randomUUID()
  for (const id of [clientId, other]) {
    assert(await createOrganisationClient(pool, scope, id, "Private directory name"))
    assert(await linkProjectClient(pool, scope, id))
  }
  const memory = () => manageMemory(pool, scope, { action: "memory" })
  const remember = async (fact, ref) => {
    const value = await manageMemory(pool, scope, { action: "remember", fact, ...(ref && { ref }) })
    assert.equal(value.status, "memory")
    const { id, version } = value.facts[0]
    return { id, version }
  }
  const selected = await remember({ ...company, clientId: null })
  const namesake = await remember({ ...company, clientId: null, source: "Second report" })
  const client = await remember({ ...company, clientId, text: "Unselected client details." })
  const original = await memory()
  const definition = { title: "Insurance check", clause: (await readContract(pool, scope)).draft.order[0], baseline: 1,
    role: "supplier", expectation: "Limit exposure.", facts: [{ ...company, party: "company", memory: selected }] }
  const test = await runContractTest(pool, scope, secret, { action: "save", revision: 1, definition })
  assert.equal(test.status, "saved")
  const request = { message, compare: [selected], locale: "en-GB", revision: 1, clientId, route: "gpt-6.3-astra", depth: "auto" }
  const run = patch => extractMemory(pool, scope, secret, { ...request, ...patch })
  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "deal"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  let version = 0
  const grant = async patch => assert(await saveAiPolicy(pool, scope, version++, { ...policy, ...patch }))
  const approvalFor = async () => {
    const preview = await run()
    assert.equal(preview.status, "preview")
    return preview.approval
  }
  await grant({ fields: ["question", "document", "history"] })
  assert.equal((await run()).status, "denied")
  await grant({ runPence: 0 })
  assert.equal((await run()).status, "budget")
  await grant()
  for (const flag of ["CROSSCLAUSE_LOCAL_CHAT", "CROSSCLAUSE_SEMANTIC_REVIEW"]) {
    process.env[flag] = "0"
    assert.equal((await run()).status, "denied")
    process.env[flag] = "1"
  }
  for (const patch of [{ source: "secret" }, { message: "x".repeat(6001) }, { compare: [selected, selected] },
    { compare: [{ ...selected, text: "Spoofed" }] }, { compare: [null] }, { clientId: "missing" }]) {
    assert.equal((await run(patch)).status, "invalid")
  }
  assert.equal((await run({ message: "   " })).status, "empty")
  assert.equal((await run({ clientId: other, compare: [client] })).status, "stale")
  assert.equal((await run({ clientId: null, compare: [client] })).status, "stale")
  assert.equal((await run({ clientId: null, compare: [] })).status, "preview")
  assert.equal((await extractMemory(pool, { ...scope, actorId: randomUUID() }, secret, request)).status, "denied")

  const first = await run()
  assert.equal(first.status, "preview")
  assert.deepEqual(JSON.parse(first.input), { message, hasClient: true,
    facts: [{ ref: "M1", party: "company", kind: company.kind, text: company.text }] })
  const hidden = [...Object.values(scope), selected.id, clientId, company.source, "Private directory name", "Private studio",
    "Private agreement", definition.title, "Unselected client details."]
  for (const item of hidden) assert(!JSON.stringify(first).includes(item))
  for (const patch of [{ clientId: other }, { compare: [namesake] }, { message: "Changed account" }, { locale: "ru" }]) {
    assert.equal((await run({ approval: first.approval, ...patch })).status, "expired")
  }
  const unlink = async () => {
    const link = (await listProjectClientLinks(pool, scope)).find(item => item.id === clientId)
    assert(await unlinkProjectClient(pool, scope, clientId, randomUUID(), link.associationId))
  }
  await unlink()
  assert.equal((await run({ approval: first.approval })).status, "stale")
  assert(await linkProjectClient(pool, scope, clientId))
  assert.equal((await run({ approval: first.approval })).status, "expired")
  assert.equal(calls.length, 0)

  const approval = await approvalFor()
  const result = await run({ approval })
  assert.equal(result.status, "extracted")
  assert.deepEqual(result.suggestions[0].matches, [selected])
  assert.equal(result.suggestions[0].targets[0].reason, "linked")
  assert.equal(result.suggestions[0].targets[0].test, definition.title)
  assert.equal(result.suggestions[1].kind, "hypothetical")
  assert.equal((await run({ approval })).status, "duplicate")
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, first.input)
  for (const item of hidden) assert(!JSON.stringify(calls[0]).includes(item))
  answer = { suggestions: [conflict, { ...tentative, quote: "An invented statement." }] }
  const bad = await run({ approval: await approvalFor() })
  assert.equal(bad.status, "invalidReview")
  assert(bad.pence > 0)
  assert.deepEqual(await memory(), original)
  assert.deepEqual((await runContractTest(pool, scope, secret, { action: "list" })).tests, [test.test])

  answer = { suggestions: [conflict] }
  duringCall = async () => grant({ fields: ["question"] })
  assert.equal((await run({ approval: await approvalFor() })).status, "withheld")
  await grant()
  duringCall = async () => {
    const draft = { order: ["services"], clauses: { services: { type: "doc", content: [{ type: "paragraph" }] } } }
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  }
  assert.equal((await run({ approval: await approvalFor() })).status, "withheld")
  request.revision = 2
  const beforeCorrection = await approvalFor()
  duringCall = async () => {
    request.compare = [await remember({ ...company, clientId: null, source: "Corrected source only" }, selected)]
  }
  assert.equal((await run({ approval: await approvalFor() })).status, "withheld")
  assert.equal((await run({ approval: beforeCorrection, compare: [selected] })).status, "stale")
  assert.equal((await run({ approval: beforeCorrection })).status, "expired")
  duringCall = unlink
  assert.equal((await run({ approval: await approvalFor() })).status, "withheld")
  assert.equal(calls.length, 6)
  const account = await readAiPolicy(pool, scope)
  assert.equal(account.reservedPence, 0)
  assert.equal(account.spentPence, result.pence * calls.length)
} finally {
  transport.mock.restore()
  await pool.end()
}
