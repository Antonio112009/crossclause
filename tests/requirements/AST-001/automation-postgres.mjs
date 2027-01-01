// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { createContract, createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { managePlaybookAutomation, processPlaybookAutomation } from "../../../src/server/playbook-automation.ts"
import { readPlaybookRecords } from "../../../src/server/playbook-records.ts"
import { managePlaybookWatch, processPlaybookWatch, suppressPlaybookWatch } from "../../../src/server/playbook-watch.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWorkspaceNotifications, markWorkspaceNotificationsRead, setWorkspaceNotificationRead,
  unreadAgentAlerts } from "../../../src/server/workspace-notifications.ts"

// Only this process has the temporary signing key and synthetic transport.
// Leave the fixture web server's background worker off.
assert.equal(process.env.CROSSCLAUSE_LOCAL_CHAT, "0")
process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const tick = () => processPlaybookAutomation(pool, secret)
const sent = []
const wording = "Supply services to the customer."
const corrected = "The supplier must invoice monthly and the customer must pay within fourteen days."
const criteria = ["Issue monthly invoices.", "Require payment within fourteen days.", "Cover late payment."]
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  const input = JSON.parse(body.input)
  sent.push(input)
  await duringCall?.()
  const findings = criteria.map((_, index) => index < 2 && input.clauses[0].text === corrected ?
    { criterion: index + 1, verdict: "supported", severity: "none", reason: "The obligation is explicit.",
      next: "Retain the wording.", evidence: [{ clause: "1", quote: corrected }] } :
    { criterion: index + 1, verdict: "missing", severity: index === 2 ? "medium" : "high",
      reason: "The payment obligation is absent.", next: "Agree payment terms.", evidence: [] })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId }
  const projectId = randomUUID()
  const target = { ...owner, projectId }
  const example = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, example.projectId, "Examples"))
  assert(await createProject(pool, owner, projectId, "Delivery"))
  assert(await createContract(pool, example, "Existing terms"))
  const email = "automation-colleague@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), target, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Colleague", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const colleague = { organisationId, actorId: (await listProjectAccess(pool, target)).find(person => person.email === email).id }
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, owner, clientId, "Synthetic customer"))
  assert(await linkProjectClient(pool, example, clientId))
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [example.projectId, projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, owner, 0, policy))
  const playbook = { id: randomUUID(), version: 1 }
  const input = { name: "Supply terms", goal: "Review payment terms.", clientId, contractType: "Supply", criteria,
    role: "supplier", profile: "nonPayment", steps: ["review"], pause: "each",
    rules: [{ name: "Private phrase", mode: "required", phrase: "invoice monthly", severity: "high" }] }
  const saveBook = version => managePlaybooks(pool, example, secret, { action: "save", id: playbook.id, version, input })
  assert.equal((await saveBook(0)).status, "ok")

  async function edit(scope, text) {
    const { draft, revision: base } = await readContract(pool, scope)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    const result = await saveContract(pool, scope, { requestId: randomUUID(), base, draft })
    assert.equal(result.status, "saved")
    return result.revision
  }
  const sample = { projectId: example.projectId, contractId: example.contractId, revision: await edit(example, wording) }
  const manage = (command, who = owner) => managePlaybookAutomation(pool, who, secret, true, { playbook, ...command })
  const rule = async () => {
    const result = await manage({ action: "list" })
    assert.equal(result.status, "ok")
    return result.rules.find(row => row.projectId === projectId)
  }
  const preview = async (options = {}) => manage({ action: "preview", projectId, sample, runs: 5, runPence: 500,
    locale: "en-GB", version: (await rule())?.version ?? 0, ...options })
  const enable = (ticket, who) => manage({ action: "enable", projectId, ticket }, who)
  const setup = async options => {
    const offer = await preview(options)
    assert.equal(offer.status, "preview")
    assert.equal((await enable(offer.ticket)).status, "ok")
    assert((await rule()).enabled)
  }
  const due = async (count = 1) => {
    const result = await withOrganisationWrite(pool, owner, client => client.query(
      "UPDATE crossclause.playbook_queue SET due_at = clock_timestamp()"))
    assert.equal(result.rowCount, count)
  }
  const records = () => withOrganisationRead(pool, owner, client => readPlaybookRecords(client, owner, secret))
  const inbox = (who = owner, filter = {}) => listWorkspaceNotifications(pool, who,
    { type: "playbook-risk", priority: "attention", ...filter })

  // A saved example in a linked project is not authority to monitor elsewhere.
  assert.notEqual((await preview()).status, "preview")
  assert(await linkProjectClient(pool, target, clientId))
  for (const overrides of [{ runs: 2 }, { runPence: -1 }, { runPence: 0.1 }, { version: -1 }, { criteria }]) {
    assert.equal((await preview(overrides)).status, "invalid")
  }
  const tooLow = await preview({ runPence: 0 })
  assert.equal(tooLow.status, "preview")
  assert.equal(tooLow.ticket, "")
  assert(tooLow.quote.maxPence > 0)
  assert.equal((await preview({ runPence: 501 })).status, "budget")
  const old = await preview()
  assert(!("approval" in old.quote))
  assert(!JSON.stringify(old).includes("synthetic-automation-key"))
  assert.deepEqual(Object.keys(JSON.parse(old.quote.input)).sort(), ["clauses", "criteria", "role"])
  assert.notEqual((await enable(old.ticket, colleague)).status, "ok")
  assert.notEqual((await manage({ action: "enable", projectId: example.projectId, ticket: old.ticket })).status, "ok")
  sample.revision = await edit(example, "Example terms.")
  assert.notEqual((await enable(old.ticket)).status, "ok")
  const current = await preview()
  assert.equal((await enable(current.ticket)).status, "ok")
  assert.notEqual((await enable(current.ticket)).status, "ok")
  assert.equal((await rule()).queued, 0)
  sample.revision = await edit(example, wording)
  assert.equal(await tick(), false)
  await due(0)
  assert.equal(sent.length, 0)
  const stored = scope => withOrganisationRead(pool, scope, client => client.query("SELECT sealed FROM crossclause.playbook_automation"))
  assert.equal((await stored(colleague)).rowCount, 0)
  assert(!(await stored(owner)).rows[0].sealed.includes(playbook.id))

  // In an initially empty project the first blank agreement costs nothing.
  const blank = { ...target, contractId: randomUUID() }
  assert(await createContract(pool, blank, "Blank draft"))
  assert.equal((await rule()).queued, 1)
  assert.equal(await tick(), false)
  await due()
  assert(await tick())
  assert.equal((await rule()).state, "empty")
  assert((await rule()).enabled)
  assert.equal((await rule()).remaining, 5)
  assert.equal(sent.length, 0)

  // A new agreement with wording is assessed at revision one without a second save.
  const template = await createProjectTemplate(pool, target, randomUUID(), {
    name: "Supply", purpose: "", headings: ["Services"], clauseTexts: [wording],
  })
  const fresh = { ...target, contractId: randomUUID() }
  assert(await createContractFromProjectTemplate(pool, fresh, "New supply agreement", template, null))
  await due()
  const claim = "SELECT * FROM crossclause.claim_playbook_automation()"
  assert.equal((await withOrganisationWrite(pool, owner, client => client.query(claim))).rowCount, 0)
  assert.deepEqual((await Promise.all([tick(), tick()])).sort(), [false, true])
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].criteria, criteria)
  assert.equal(sent[0].clauses[0].text, wording)
  assert(!JSON.stringify(sent[0]).includes("Private phrase"))
  assert.equal((await rule()).remaining, 4)
  assert.equal((await rule()).spentPence, 1)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 1)
  assert.equal((await records())[0].latest.revision, 1)

  // Two semantic risks and a missing local phrase generate one private alert.
  assert.equal((await records())[0].latest.local[0].rule.name, "Private phrase")
  const { notifications, unread } = await inbox()
  assert.equal(notifications.length, 1)
  assert.equal(unread, 1)
  const [notice] = notifications
  assert.equal(notice.source, "playbook")
  assert.equal(notice.contractId, fresh.contractId)
  assert.equal(notice.subjectId, playbook.id)
  assert.deepEqual(notice.playbook, { revision: 1, count: 3 })
  assert(!JSON.stringify(notice).includes("Private phrase"))
  assert(!JSON.stringify(notice).includes(wording))
  assert.equal((await inbox(colleague)).notifications.length, 0)
  assert.equal((await inbox(owner, { priority: "routine" })).notifications.length, 0)
  assert.equal(await unreadAgentAlerts(pool, owner), 1)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
  assert.equal((await inbox()).notifications.length, 0)
  assert.equal(await unreadAgentAlerts(pool, owner), 0)
  assert(!await setWorkspaceNotificationRead(pool, owner, notice, true))
  process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
  assert(!await setWorkspaceNotificationRead(pool, colleague, notice, true))
  assert(await setWorkspaceNotificationRead(pool, owner, notice, true))
  assert.equal(await unreadAgentAlerts(pool, owner), 0)
  assert(await setWorkspaceNotificationRead(pool, owner, notice, false))
  await markWorkspaceNotificationsRead(pool, owner, example.projectId, "playbook-risk", "attention")
  assert.equal((await inbox()).unread, 1)
  await markWorkspaceNotificationsRead(pool, owner, projectId, "playbook-risk", "attention")
  assert.equal((await inbox()).unread, 0)
  assert.equal((await records())[0].latest.findings.length, 3)

  // Coalesce colleague edits. A resolved high risk retires the old event
  // while a medium issue remains visible in the private assessment.
  const other = { ...fresh, actorId: colleague.actorId }
  await edit(other, "Preliminary wording.")
  assert.equal((await inbox()).notifications.length, 0)
  assert(!await setWorkspaceNotificationRead(pool, owner, notice, false))
  await edit(other, corrected)
  assert.equal((await rule()).queued, 1)
  assert.equal(await tick(), false)
  await due()
  assert(await tick())
  assert.equal(sent.length, 2)
  assert.equal(sent.at(-1).clauses[0].text, corrected)
  assert.equal((await inbox()).notifications.length, 0)
  const [checked] = await records()
  assert.equal(checked.previous.revision, 1)
  assert.equal(checked.latest.revision, 3)
  assert.equal(checked.latest.findings[2].severity, "medium")
  assert.deepEqual(checked.latest.local, [])
  assert.equal((await readContract(pool, fresh)).revision, 3)

  // An approved immediate replay or a matching agreement monitor takes
  // priority over the project grant for that one agreement and playbook.
  const revision = await edit(other, wording)
  await withOrganisationWrite(pool, owner, client => suppressPlaybookWatch(client, fresh, playbook, revision))
  await due(0)
  const monitor = command => managePlaybookWatch(pool, fresh, secret, true, command)
  const single = await monitor({ action: "preview", version: 0, runs: 1, runPence: 500,
    request: { action: "assess", revision, playbook, locale: "en-GB", route: modelFor("review"), depth: "auto" } })
  assert.equal(single.status, "preview")
  assert.equal((await monitor({ action: "enable", ticket: single.ticket })).status, "ok")
  await edit(other, corrected)
  await due(0)
  await withOrganisationWrite(pool, owner, client => client.query(
    "UPDATE crossclause.playbook_watch SET due_at = clock_timestamp() WHERE due_at IS NOT NULL"))
  assert(await processPlaybookWatch(pool, secret))
  assert.equal(await tick(), false)
  assert.equal(sent.length, 3)
  assert.equal((await rule()).remaining, 3)

  // Replacing a rule clears its queue. Two contracts compete for the same
  // last allowance and must not both call the model.
  await edit(blank, wording)
  assert.equal((await rule()).queued, 1)
  await setup({ runs: 1 })
  await due(0)
  await edit(other, wording)
  await edit(blank, corrected)
  await due(2)
  await Promise.all([tick(), tick()])
  assert.equal(sent.length, 4)
  assert.equal((await rule()).state, "exhausted")
  assert.equal((await rule()).remaining, 0)
  assert.equal((await rule()).queued, 0)
  assert.equal(await tick(), false)

  // A longer document exceeds the authorisation for the priced sample.
  const { maxPence } = (await preview()).quote
  await setup({ runPence: maxPence })
  await edit(other, wording + " terms".repeat(500))
  await due()
  assert(await tick())
  assert.equal((await rule()).state, "budget")
  assert.equal((await rule()).remaining, 5)
  assert.equal(sent.length, 4)

  // The organisation has already spent money this month. A per-call
  // authorisation does not override the shared monthly allowance.
  assert(await saveAiPolicy(pool, owner, 1, { ...policy, runPence: maxPence, monthlyPence: maxPence }))
  await setup({ runPence: maxPence })
  await edit(other, wording)
  await due()
  assert(await tick())
  assert.equal((await rule()).state, "budget")
  assert.equal((await rule()).enabled, false)
  assert.equal(sent.length, 4)
  assert(await saveAiPolicy(pool, owner, 2, policy))

  // A change during dispatch must not publish obsolete evidence. The next
  // revision remains queued, and stale receipts cannot dismiss a new alert.
  await setup()
  await edit(other, wording)
  await due()
  duringCall = () => edit(other, "Current supply terms.")
  assert(await tick())
  duringCall = undefined
  assert.equal((await inbox()).notifications.length, 0)
  assert.equal((await rule()).queued, 1)
  await due()
  assert(await tick())
  assert.equal(sent.length, 6)
  assert.equal((await inbox()).unread, 1)
  assert(!await setWorkspaceNotificationRead(pool, owner, notice, true))
  assert.equal((await inbox()).unread, 1)

  // Manual stop and losing and regaining a client association cannot
  // reauthorise a queued assessment.
  await edit(blank, corrected)
  await due()
  assert.equal((await manage({ action: "disable", projectId, version: (await rule()).version })).status, "ok")
  assert.equal(await tick(), false)
  await setup()
  await edit(blank, wording)
  await due()
  const [{ associationId }] = await listProjectClientLinks(pool, target)
  assert(await unlinkProjectClient(pool, target, clientId, randomUUID(), associationId))
  assert(await linkProjectClient(pool, target, clientId))
  assert.equal((await rule()).enabled, false)
  assert.equal(await tick(), false)
  assert.equal((await inbox()).notifications.length, 0)
  assert.deepEqual(await records(), [])
  assert.equal(sent.length, 6)

  // A worker lost after claiming an item could already have sent it. No
  // replacement worker may take the same item or the rest of the queue.
  await setup()
  await edit(blank, corrected)
  await edit(other, wording)
  await due(2)
  const lease = await pool.query(claim)
  assert.equal(lease.rowCount, 1)
  assert.deepEqual(Object.keys(lease.rows[0]).sort(), ["lease", "payload"])
  // Even a valid worker token cannot be used to stop a lease from a user session.
  for (const actor of [owner, colleague]) {
    await withOrganisationWrite(pool, actor, client => client.query(
      "SELECT crossclause.stop_playbook_automation($1)", [lease.rows[0].lease]))
    assert.equal((await rule()).state, "running")
  }
  assert.equal(await tick(), false)
  await withOrganisationWrite(pool, owner, client => client.query(
    "UPDATE crossclause.playbook_automation SET claimed_at = now() - interval '6 minutes' WHERE ticket IS NOT NULL"))
  assert.equal(await tick(), false)
  assert.equal((await rule()).state, "uncertain")
  assert.equal((await rule()).enabled, false)
  await due(0)
  assert.equal(sent.length, 6)

  await setup()
  await edit(blank, wording)
  await due()
  duringCall = () => { throw Error("Transport interrupted") }
  assert(await tick())
  assert.equal((await rule()).state, "uncertain")
  assert.equal((await rule()).enabled, false)
  assert((await readAiPolicy(pool, owner)).reservedPence > 0)
  await edit(other, wording)
  await due(0)
  assert.equal(await tick(), false)
  assert.equal(sent.length, 7)

  // Stop immediately but retain a receipt for the admitted call. The
  // returning answer cannot create a finding or restart the rule.
  await setup()
  await edit(blank, wording)
  await due()
  duringCall = async () => {
    const version = (await rule()).version
    assert.equal((await manage({ action: "disable", projectId, version })).status, "ok")
    assert.equal((await rule()).enabled, false)
    assert.equal((await preview()).status, "changed")
  }
  assert(await tick())
  assert.equal((await rule()).state, "disabled")
  assert.equal((await rule()).spentPence, 1)
  assert.equal((await rule()).remaining, 4)
  assert.equal(sent.length, 8)
  assert.deepEqual(await records(), [])

  // The project that provided the sole accessible example can be withdrawn.
  await setup()
  await edit(blank, wording)
  await due()
  const [link] = await listProjectClientLinks(pool, example)
  assert(await unlinkProjectClient(pool, example, clientId, randomUUID(), link.associationId))
  assert(await linkProjectClient(pool, example, clientId))
  assert.equal((await rule()).enabled, false)
  assert.equal(await tick(), false)
  assert.equal(sent.length, 8)
} finally {
  transport.mock.restore()
  await pool.end()
}
