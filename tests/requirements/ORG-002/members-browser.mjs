// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisation, listMembershipRevocations, listOrganisationMembers, revokeOrganisationMember, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const org = owner.url()
  const scope = { organisationId: new URL(org).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic membership project"))
  const project = `${org}/projects/${scope.projectId}`
  const member = { email: "member-directory-reader@example.test", name: "Synthetic directory participant", role: "reader", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reader, member)
  await enrolFirstSession(reader, { origin, ...member })
  await owner.goto(org)
  await owner.getByRole("link", { name: "Members", exact: true }).click()
  await owner.waitForURL(org + "/members")
  const table = owner.getByRole("table", { name: "Members", exact: true })
  await table.getByRole("rowheader", { name: "Browser Owner", exact: true }).waitFor()
  const participant = table.getByRole("row").filter({ hasText: member.name })
  await participant.getByRole("rowheader", { name: member.name, exact: true }).waitFor()
  await participant.getByRole("cell", { name: /^reader$/i }).waitFor()
  assert.match(await participant.locator("time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T/)

  await reader.goto(org)
  assert.equal(await reader.getByRole("link", { name: "Members", exact: true }).count(), 0)
  assert.equal((await reader.request.get(org + "/members")).status(), 404)
  const access = await listProjectAccess(pool, scope)
  const readerId = access.find(person => person.email === member.email)?.id
  assert(readerId)
  assert.deepEqual(await listOrganisationMembers(pool, { ...scope, actorId: readerId }), [])

  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Synthetic separate workspace"))
  await owner.goto(`${origin}/workspace/${other.organisationId}/members`)
  await table.getByRole("rowheader", { name: "Browser Owner", exact: true }).waitFor()
  assert.equal(await participant.count(), 0)
  const outsideScope = await withOrganisationRead(pool, other, client =>
    client.query("SELECT FROM crossclause.list_organisation_members($1)", [scope.organisationId]))
  assert.equal(outsideScope.rowCount, 0)

  assert.equal((await reader.request.get(project)).status(), 200)
  await owner.goto(project + "/people")
  const remove = owner.getByRole("button", { name: "Remove access for " + member.name, exact: true })
  await remove.click()
  await remove.waitFor({ state: "hidden" })
  assert.equal((await reader.request.get(project)).status(), 404)
  await owner.goto(org + "/members")
  await participant.getByRole("rowheader", { name: member.name, exact: true }).waitFor()

  const memberDetails = (await listOrganisationMembers(pool, scope)).find(item => item.id === readerId)
  const ownerDetails = (await listOrganisationMembers(pool, scope)).find(item => item.id === scope.actorId)
  assert(memberDetails && ownerDetails)
  const removal = { accountId: readerId, version: memberDetails.version, requestId: randomUUID() }
  assert.equal(await revokeOrganisationMember(pool, { ...scope, actorId: readerId }, removal), false)
  assert.equal(await revokeOrganisationMember(pool, other, removal), false)
  assert.equal(await revokeOrganisationMember(pool, scope, { ...removal, version: "1" }), false)
  assert.equal(await revokeOrganisationMember(pool, scope, {
    accountId: ownerDetails.id, version: ownerDetails.version, requestId: randomUUID(),
  }), false)

  async function inviteFor(projectScope, title, accept) {
    assert(await createProject(pool, projectScope, projectScope.projectId, title))
    const path = origin + "/workspace/" + projectScope.organisationId + "/projects/" + projectScope.projectId
    await owner.goto(path + "/people")
    const link = await createInvitationLink(owner, member)
    if (accept) {
      await reader.goto(link)
      await reader.getByRole("button", { name: "Accept invitation", exact: true }).click()
      await reader.waitForURL(path)
    }
    return { path, link }
  }

  const restored = await inviteFor({ ...scope, projectId: randomUUID() }, "Another project in the organisation", true)
  const second = await inviteFor({ ...scope, projectId: randomUUID() }, "A second active grant", true)
  const unrelated = await inviteFor({ ...other, projectId: randomUUID() }, "Separate organisation access", true)
  const pending = await inviteFor({ ...scope, projectId: randomUUID() }, "Pending membership invite project", false)
  assert.equal((await reader.request.get(restored.path)).status(), 200)
  assert.equal((await reader.request.get(unrelated.path)).status(), 200)
  await owner.goto(org + "/members")
  const ownerRow = table.getByRole("row").filter({ hasText: "Browser Owner" })
  assert.equal(await ownerRow.getByText(/^Remove access/).count(), 0)
  await participant.getByText("Remove access for " + member.name, { exact: true }).click()
  await participant.getByText(member.name + " will lose access to every project in this organisation.", { exact: true }).waitFor()
  assert.equal((await reader.request.get(restored.path)).status(), 200)
  await participant.getByRole("button", { name: "Remove organisation access", exact: true }).click()
  await participant.waitFor({ state: "hidden" })

  assert.equal((await reader.request.get(restored.path)).status(), 404)
  assert.equal((await reader.request.get(second.path)).status(), 404)
  assert.equal((await reader.request.get(project)).status(), 404)
  assert.equal((await reader.request.get(org)).status(), 404)
  assert.equal((await reader.request.get(unrelated.path)).status(), 200)
  await reader.goto(pending.link)
  await reader.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await reader.getByRole("alert").getByText(/This invitation could not be accepted/).waitFor()
  assert.equal((await reader.request.get(pending.path)).status(), 404)

  const [event] = (await listMembershipRevocations(pool, scope, null)).events
  assert(event)
  assert.equal(event.affectedId, readerId)
  assert.equal(event.actorId, scope.actorId)
  assert.equal(event.role, "reader")
  assert.equal(event.joinedAt.toISOString(), memberDetails.joinedAt.toISOString())
  assert.equal(await revokeOrganisationMember(pool, scope, { ...removal, requestId: event.requestId }), true)
  assert.equal(await revokeOrganisationMember(pool, scope, removal), false)
  assert.equal((await listMembershipRevocations(pool, scope, null)).events.length, 1)
  assert.deepEqual((await listMembershipRevocations(pool, other, null)).events, [])
  assert.deepEqual((await listMembershipRevocations(pool, { ...scope, actorId: readerId }, null)).events, [])
  await assert.rejects(pool.query("DELETE FROM crossclause.organisation_member_revocation"), { code: "42501" })
  const history = owner.getByRole("region", { name: "Membership history", exact: true })
  await history.getByText("Removed access for " + member.name, { exact: true }).waitFor()
  assert(!(await history.textContent()).includes(member.email))
  await history.getByText("Event details", { exact: true }).click()
  await history.getByText(event.requestId, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
