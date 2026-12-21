// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as pause } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { decideOwnershipTransfer, listOwnershipTransfers, offerOwnershipTransfer, openOwnershipTransfer } from "../../../src/server/organisation-ownership.ts"
import { updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { changeOrganisationMemberRole, createOrganisation, listOrganisationMembers, readOrganisation, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, listProjectInvitations } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const adminConnection = new URL(db)
assert.equal(adminConnection.hostname, "127.0.0.1")
assert.equal(adminConnection.username, "crossclause_app")
adminConnection.username = "postgres"
adminConnection.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminConnection.href })
const pool = new Pool({ connectionString: db })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

try {
  const owner = await browser.newPage()
  const recipient = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, recipient, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, actorId }
  const route = workspace + "/ownership"
  const bankDetails = workspace + "/bank-details"
  const instructions = "Synthetic payment instructions for the ownership handover"
  assert.equal(await saveCompanyBankDetails(pool, scope, { base: 0, requestId: randomUUID(), instructions }), "saved")
  const originalBankView = await owner.request.get(bankDetails + "?version=1")
  assert.equal(originalBankView.status(), 200)
  assert((await originalBankView.text()).includes(instructions))
  const shared = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  const hidden = { ...scope, projectId: randomUUID() }
  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Independent owner workspace"))
  assert(await createProject(pool, shared, shared.projectId, "Shared handover project"))
  assert(await createProject(pool, hidden, hidden.projectId, "Restricted handover project"))
  assert(await createContract(pool, shared, "Agreement written by the previous owner"))
  const retainedContract = workspace + "/projects/" + shared.projectId + "/contracts/" + shared.contractId
  await admin.query("INSERT INTO crossclause.project_grant (organisation_id, project_id, account_id) VALUES ($1, $2, $3)",
    [organisationId, shared.projectId, actorId])
  assert.deepEqual(await updateOrganisationTwoFactor(pool, scope, 1, false), { required: false, version: 2 })

  const candidate = { email: "next-owner@example.test", name: "Synthetic next owner", role: "editor", password }
  const bystander = { email: "ownership-reader@example.test", name: "Synthetic ownership reader", role: "reader", password }
  const people = workspace + "/projects/" + shared.projectId + "/people"
  await owner.goto(people)
  await registerColleague(owner, recipient, candidate)
  await registerColleague(owner, reader, bystander)
  const members = await listProjectAccess(pool, shared)
  const candidateScope = { ...scope, actorId: members.find(member => member.email === candidate.email).id }
  const readerScope = { ...scope, actorId: members.find(member => member.email === bystander.email).id }
  const candidateSelection = async () => {
    const member = (await listOrganisationMembers(pool, scope)).find(row => row.id === candidateScope.actorId)
    return { recipientId: member.id, version: member.version, roleEvent: member.roleEvent }
  }
  const initial = await candidateSelection()
  const offered = (selection, requestId = randomUUID()) => offerOwnershipTransfer(pool, scope, { ...selection, requestId })
  const decide = (actor, id, decision, requestId = randomUUID()) => decideOwnershipTransfer(pool, actor, { id, decision, requestId })
  const hiddenProject = workspace + "/projects/" + hidden.projectId
  const workingRole = await readOrganisation(pool, candidateScope)
  assert.equal(workingRole.role, "editor")
  assert.equal(await offerOwnershipTransfer(pool, readerScope, { ...initial, requestId: randomUUID() }), false)
  assert.equal(await offerOwnershipTransfer(pool, other, { ...initial, requestId: randomUUID() }), false)
  assert.equal(await offered({ ...initial, recipientId: actorId }), false)

  const withdrawn = randomUUID()
  assert.equal(await offered(initial, withdrawn), true)
  assert.equal(await offered(initial, withdrawn), true)
  assert.equal(await offered(initial), false)
  assert.equal(await openOwnershipTransfer(pool, readerScope), null)
  assert.equal(await decide(readerScope, withdrawn, "accepted"), false)
  assert.equal(await decide(candidateScope, withdrawn, "withdrawn"), false)
  assert.equal(await decide(scope, withdrawn, "withdrawn"), true)
  assert.equal(await decide(candidateScope, withdrawn, "accepted"), false)
  assert.equal((await readOrganisation(pool, scope)).role, "owner")

  const expired = randomUUID()
  assert.equal(await offered(initial, expired), true)
  await admin.query("UPDATE crossclause.organisation_ownership_transfer SET offered_at = now() - interval '25 hours' WHERE offer_id = $1", [expired])
  assert.equal(await decide(candidateScope, expired, "accepted"), false)
  assert.equal(await openOwnershipTransfer(pool, candidateScope), null)

  const stale = randomUUID()
  assert.equal(await offered(initial, stale), true)
  for (const role of ["reviewer", "editor"]) {
    const current = await candidateSelection()
    assert.equal(await changeOrganisationMemberRole(pool, scope, {
      accountId: current.recipientId, version: current.version, roleEvent: current.roleEvent, requestId: randomUUID(), role,
    }), "saved")
  }
  assert.equal(await decide(candidateScope, stale, "accepted"), false)
  assert.equal(await decide(scope, stale, "withdrawn"), true)
  assert.equal(await offered(initial), false)

  const declined = randomUUID()
  assert.equal(await offered(await candidateSelection(), declined), true)
  assert.equal(await decide(candidateScope, declined, "declined"), true)
  assert.equal((await readOrganisation(pool, candidateScope)).role, "editor")

  const secret = "synthetic-ownership-test-invitation-secret"
  const invitationId = randomUUID()
  const invitation = await issueProjectInvitation(pool, secret, hidden, { id: invitationId, email: bystander.email, role: "reader" })
  const incoming = await issueProjectInvitation(pool, secret, hidden, { id: randomUUID(), email: candidate.email, role: "editor" })
  const independent = { ...other, projectId: randomUUID() }
  assert(await createProject(pool, other, independent.projectId, "Independent invitation project"))
  assert(await issueProjectInvitation(pool, secret, independent, { id: randomUUID(), email: bystander.email, role: "reader" }))
  assert(invitation && incoming)

  await owner.goto(workspace + "/members")
  await owner.getByRole("link", { name: "Ownership transfers", exact: true }).click()
  await field(owner, "Choose a member").selectOption({ label: candidate.name + " · editor" })
  await owner.getByRole("checkbox").check()
  await button(owner, "Send ownership offer").click()
  await owner.getByRole("heading", { name: "Current ownership offer", exact: true }).waitFor()
  const offer = await openOwnershipTransfer(pool, scope)
  assert.equal(offer.recipientId, candidateScope.actorId)
  assert.equal((await readOrganisation(pool, candidateScope)).role, "editor")
  assert.deepEqual(await listOwnershipTransfers(pool, candidateScope, null), { events: [], earlier: null })

  await recipient.goto(origin + "/sign-in")
  await field(recipient, "Email").fill(candidate.email)
  await field(recipient, "Password").fill(password)
  await button(recipient, "Sign in").click()
  await recipient.getByRole("link", { name: "Set up later", exact: true }).click()
  await recipient.waitForURL(origin + "/workspace")
  await recipient.goto(route)
  await recipient.getByText("Confirm two-factor authentication in this session", { exact: false }).waitFor()
  assert.equal(await recipient.getByText("Accept ownership", { exact: true }).count(), 0)
  await button(recipient, "Sign out").click()
  await recipient.waitForURL(origin + "/sign-in")
  await enrolFirstSession(recipient, { origin, ...candidate })
  assert.equal((await recipient.request.get(hiddenProject)).status(), 404)
  assert.equal((await recipient.request.get(bankDetails)).status(), 404)

  await recipient.goto(workspace)
  await recipient.getByRole("link", { name: "Review an ownership offer", exact: true }).click()
  await recipient.getByText("Accept ownership", { exact: true }).click()
  // Hold a pending invitation so a new issue races with the already-started handover.
  const locked = await admin.connect()
  let lateInvitation
  async function waitForLock(queryFragment) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const { rows } = await admin.query(`SELECT EXISTS (
        SELECT FROM pg_stat_activity WHERE usename = 'crossclause_app' AND wait_event_type = 'Lock' AND query LIKE $1
      ) AS blocked`, [`%${queryFragment}%`])
      if (rows[0].blocked) return
      await pause(40)
    }
    assert.fail(`Expected a transaction to wait for a lock in ${queryFragment}`)
  }
  try {
    await locked.query("BEGIN")
    await locked.query("SELECT invitation_id FROM crossclause.project_invitation WHERE invitation_id = $1 FOR UPDATE", [invitationId])
    await button(recipient, "Confirm ownership transfer").click({ noWaitAfter: true })
    await waitForLock("crossclause.decide_organisation_ownership")
    lateInvitation = issueProjectInvitation(pool, secret, hidden, { id: randomUUID(), email: bystander.email, role: "reader" })
      .then(value => ({ value }), error => ({ error }))
    await waitForLock("INSERT INTO crossclause.project_invitation")
  } finally {
    await locked.query("ROLLBACK")
    locked.release()
  }
  assert.deepEqual(await lateInvitation, { value: null })
  await recipient.waitForURL(workspace + "/members")
  const directory = recipient.getByRole("table", { name: "Members", exact: true })
  await directory.getByRole("row").filter({ hasText: candidate.name }).getByRole("cell", { name: /^owner$/i }).waitFor()
  await directory.getByRole("row").filter({ hasText: "Browser Owner" }).getByRole("cell", { name: /^reader$/i }).waitFor()

  assert.equal((await owner.request.get(workspace + "/members")).status(), 404)
  assert.equal((await owner.request.get(hiddenProject)).status(), 404)
  assert.equal((await owner.request.get(retainedContract)).status(), 200)
  assert.equal((await owner.request.get(bankDetails)).status(), 404)
  assert.equal((await owner.request.get(bankDetails + "?version=1")).status(), 404)
  for (const address of [bankDetails, bankDetails + "?version=1"]) {
    const response = await recipient.request.get(address)
    assert.equal(response.status(), 200)
    assert((await response.text()).includes(instructions))
  }
  assert.equal((await readContract(pool, shared)).canEdit, false)
  assert.equal((await recipient.request.get(hiddenProject)).status(), 200)
  assert.equal((await listProjectInvitations(pool, { ...hidden, actorId: candidateScope.actorId })).length, 0)
  assert.equal(await acceptProjectInvitation(pool, invitation.token, readerScope.actorId), null)
  assert.equal(await acceptProjectInvitation(pool, incoming.token, candidateScope.actorId), null)
  assert.equal((await listProjectInvitations(pool, independent)).length, 1)
  assert.equal((await readOrganisation(pool, other)).role, "owner")
  const authorship = await admin.query("SELECT created_by FROM crossclause.contract_revision WHERE organisation_id = $1 AND contract_id = $2",
    [organisationId, shared.contractId])
  assert.deepEqual(authorship.rows, [{ created_by: actorId }])

  await recipient.getByRole("link", { name: "Ownership transfers", exact: true }).click()
  await recipient.getByText("Ownership transferred", { exact: true }).waitFor()
  const accepted = (await listOwnershipTransfers(pool, candidateScope, null)).events.filter(event => event.outcome === "accepted")
  assert.deepEqual(accepted.map(event => [event.id, event.senderId, event.recipientId, event.role]),
    [[offer.id, actorId, candidateScope.actorId, "editor"]])
  assert.equal(await decide(candidateScope, offer.id, "accepted", accepted[0].decisionRequestId), true)
  assert.equal(await decide(candidateScope, offer.id, "accepted"), false)
  assert.equal((await listOwnershipTransfers(pool, candidateScope, null)).events.filter(event => event.outcome === "accepted").length, 1)
  assert.deepEqual(await listOwnershipTransfers(pool, scope, null), { events: [], earlier: null })
  await assert.rejects(withOrganisationWrite(pool, candidateScope, client =>
    client.query("UPDATE crossclause.organisation_ownership_transfer SET outcome = 'withdrawn'")), { code: "42501" })
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
