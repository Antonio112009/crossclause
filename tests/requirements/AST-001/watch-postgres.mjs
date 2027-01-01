// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { managePlaybookWatch, processPlaybookWatch, suppressPlaybookWatch } from "../../../src/server/playbook-watch.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

// Keep the fixture web server's worker off. Only the two competing workers
// launched here have this test's ephemeral secret and synthetic transport.
assert.equal(process.env.CROSSCLAUSE_LOCAL_CHAT, "0")
process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const tick = () => processPlaybookWatch(pool, secret)
const sent = []
const findings = [{ criterion: 1, verdict: "missing", severity: "high", reason: "No payment deadline is specified.",
  next: "Add a clear deadline for payment.", evidence: [] }]
let duringCall
let text = JSON.stringify({ findings })
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  sent.push(JSON.parse(body.input))
  if (duringCall) await duringCall()
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Supply"))
  assert(await createContract(pool, owner, "Supplier terms"))
  const email = "watch-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Author", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, owner, clientId, "Private counterparty"))
  assert(await linkProjectClient(pool, owner, clientId))
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [owner.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, owner, 0, policy))
  const playbook = { id: randomUUID(), version: 1 }
  const input = { name: "Private invoice review", goal: "Check deadlines.", clientId, contractType: "Supply",
    role: "supplier", profile: "nonPayment", steps: ["integrity", "review"], pause: "each",
    rules: [{ name: "Local rule", mode: "forbidden", phrase: "This stays local", severity: "high" }],
    criteria: ["Payment must have a clear deadline."] }
  const saveBook = version => managePlaybooks(pool, editor, secret, { action: "save", id: playbook.id, version, input })
  assert.equal((await saveBook(0)).status, "ok")
  const request = { action: "assess", revision: 1, locale: "en-GB", route: modelFor("review"), depth: "auto", playbook }
  async function edit(note = "") {
    const { draft, revision: base } = await readContract(pool, owner)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Delivery " + base + note }] }]
    const saved = await saveContract(pool, owner, { requestId: randomUUID(), base, draft })
    assert.equal(saved.status, "saved")
    request.revision = saved.revision
  }
  const run = (command, scope = editor) => managePlaybookWatch(pool, scope, secret, true, command)
  const watch = async () => {
    const result = await run({ action: "read" })
    assert.equal(result.status, "ok")
    return result.watch
  }
  const preview = async (options = {}) => run({ action: "preview", version: (await watch())?.version ?? 0,
    runs: 3, runPence: 500, request, ...options })
  const enable = ticket => run({ action: "enable", ticket })
  const setup = async (options = {}) => {
    const quote = await preview(options)
    assert.equal(quote.status, "preview")
    assert.equal((await enable(quote.ticket)).status, "ok")
  }
  const due = async () => {
    const result = await withOrganisationWrite(pool, editor, client => client.query(
      "UPDATE crossclause.playbook_watch SET due_at = clock_timestamp() WHERE due_at IS NOT NULL"))
    assert.equal(result.rowCount, 1)
  }
  await edit()
  for (const options of [{ runs: 4 }, { runPence: -1 }, { runPence: 0.5 }, { version: -1 },
    { request: { ...request, criteria: input.criteria } }]) assert.equal((await preview(options)).status, "invalid")
  const overCap = await preview({ runPence: 0 })
  assert.equal(overCap.status, "preview")
  assert(overCap.quote.maxPence > 0)
  assert.equal(overCap.ticket, "")
  assert.equal((await enable(overCap.ticket)).status, "invalid")
  const stale = await preview()
  assert.equal(stale.status, "preview")
  assert(!("approval" in stale.quote))
  assert(!JSON.stringify(stale).includes("synthetic-watch-key"))
  assert.deepEqual(Object.keys(JSON.parse(stale.quote.input)).sort(), ["clauses", "criteria", "role"])
  assert.equal((await run({ action: "enable", ticket: stale.ticket }, owner)).status, "invalid")
  await edit()
  assert.equal((await enable(stale.ticket)).status, "changed")
  const current = await preview()
  assert.deepEqual((await Promise.all([enable(current.ticket), enable(current.ticket)])).map(r => r.status).sort(), ["changed", "ok"])
  assert.equal((await watch()).state, "waiting")
  assert.equal(await tick(), false)
  assert.equal(sent.length, 0)

  await edit()
  await edit(" together")
  assert.equal((await watch()).state, "pending")
  assert.equal(await tick(), false)
  await due()
  const claim = "SELECT * FROM crossclause.claim_playbook_watch()"
  assert.equal((await withOrganisationWrite(pool, editor, client => client.query(claim))).rowCount, 0)
  assert.deepEqual((await Promise.all([tick(), tick()])).sort(), [false, true])
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].criteria, input.criteria)
  assert(sent[0].clauses[0].text.endsWith("together"))
  assert(!JSON.stringify(sent[0]).includes("This stays local"))
  assert.equal((await watch()).remaining, 2)
  assert.deepEqual((await watch()).last, { revision: request.revision, findings, pence: 1 })
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 1)
  const record = "SELECT sealed, result FROM crossclause.playbook_watch"
  const { rows: [stored] } = await withOrganisationRead(pool, editor, client => client.query(record))
  assert(!stored.sealed.includes(request.route))
  assert(!stored.result.includes(findings[0].reason))
  assert.equal((await withOrganisationRead(pool, owner, client => client.query(record))).rowCount, 0)
  assert.deepEqual(await run({ action: "read" }, owner), { status: "ok", watch: null })

  await edit()
  const suppress = revision => withOrganisationWrite(pool, editor, client =>
    suppressPlaybookWatch(client, editor, playbook, revision))
  await suppress(request.revision - 1)
  assert.equal((await watch()).state, "pending")
  await suppress(request.revision)
  assert.equal((await watch()).state, "skipped")
  assert.equal((await watch()).remaining, 2)
  assert.equal((await watch()).due, null)
  assert.equal((await watch()).last.revision, request.revision - 1)

  // Saving during a response withholds stale findings and queues the newer
  // wording for the next quiet period, including on the last allowed run.
  duringCall = () => edit(" during response")
  await edit()
  await due()
  assert(await tick())
  duringCall = null
  assert.equal((await watch()).state, "pending")
  assert.equal((await watch()).remaining, 1)
  await due()
  assert(await tick())
  assert.equal((await watch()).state, "exhausted")
  assert.equal((await watch()).remaining, 0)
  await edit()
  assert.equal((await watch()).due, null)
  assert.equal(sent.length, 3)

  const { quote } = await preview()
  await setup({ runPence: quote.maxPence })
  await edit(" terms".repeat(500))
  await due()
  assert(await tick())
  assert.equal((await watch()).state, "budget")
  assert.equal(sent.length, 3)
  await edit()
  await setup()
  await edit()
  await due()
  process.env.CROSSCLAUSE_OPENAI_API_KEY = "changed-watch-key"
  assert(await tick())
  assert.equal((await watch()).state, "changed")
  assert.equal(sent.length, 3)
  process.env.CROSSCLAUSE_OPENAI_API_KEY = "synthetic-watch-key"
  await setup()
  await edit()
  await due()
  text = "{}"
  assert(await tick())
  assert.equal((await watch()).state, "invalidAnswer")
  assert.equal((await watch()).charge, 1)
  assert.equal((await watch()).last, null)
  assert.equal((await watch()).enabled, false)

  await setup()
  await edit()
  await due()
  assert.equal((await run({ action: "disable", version: (await watch()).version })).status, "ok")
  assert.equal((await watch()).state, "disabled")
  assert.equal(await tick(), false)
  await setup()
  await edit()
  await due()
  assert.equal((await pool.query(claim)).rowCount, 1)
  await withOrganisationWrite(pool, editor, client =>
    client.query("UPDATE crossclause.playbook_watch SET claimed_at = now() - interval '6 minutes'"))
  assert.equal(await tick(), false)
  assert.equal((await watch()).state, "uncertain")
  assert.equal((await watch()).enabled, false)
  assert.equal(sent.length, 4)

  await setup()
  assert.equal((await saveBook(1)).status, "ok")
  assert.equal((await watch()).state, "changed")
  playbook.version++
  await setup()
  assert(await saveAiPolicy(pool, owner, 1, policy))
  assert.equal((await watch()).enabled, false)
  // The organisation has already spent money this month. A quotation
  // fitting the per-run limit can still fail at atomic budget admission.
  const { maxPence } = (await preview()).quote
  assert(await saveAiPolicy(pool, owner, 2, { ...policy, runPence: maxPence, monthlyPence: maxPence }))
  await setup()
  await edit()
  await due()
  assert(await tick())
  assert.equal((await watch()).state, "budget")
  assert.equal((await watch()).remaining, 3)
  assert.equal(sent.length, 4)
  assert(await saveAiPolicy(pool, owner, 3, policy))
  await setup()
  const [{ associationId }] = await listProjectClientLinks(pool, owner)
  assert(await unlinkProjectClient(pool, owner, clientId, randomUUID(), associationId))
  assert(await linkProjectClient(pool, owner, clientId))
  assert.equal((await watch()).enabled, false)
  await setup()
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.equal((await watch()).enabled, false)
  await setup()
  await edit()
  await due()
  assert(await revokeProjectAccess(pool, owner, member.id, member.grantVersion))
  assert.equal((await run({ action: "read" })).status, "denied")
  assert.equal(await tick(), false)
  assert.equal(sent.length, 4)
} finally {
  transport.mock.restore()
  await pool.end()
}
