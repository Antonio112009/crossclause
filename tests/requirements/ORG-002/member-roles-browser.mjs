// SPDX-License-Identifier: AGPL-3.0-only
import { viewButton, viewMenu } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { changeOrganisationMemberRole, listMembershipRoleChanges, listOrganisationMembers } from "../../../src/server/organisations.ts"
import { acceptProjectInvitation, issueProjectInvitation, listProjectInvitations } from "../../../src/server/project-invitations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Shared role test project"))
  assert(await createContract(pool, scope, "Synthetic role test agreement"))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Before role change" })
  assert(snapshot)
  const separate = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, separate, separate.projectId, "Separate role test project"))
  const project = organisation + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const members = organisation + "/members"
  const colleague = { email: "changing-role@example.test", name: "Synthetic role colleague", role: "editor", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const granted = (await listProjectAccess(pool, scope)).find(person => person.email === colleague.email)
  assert(granted)
  const editorScope = { ...scope, actorId: granted.id }
  assert.equal((await readContract(pool, editorScope)).canEdit, true)
  const word = contract + "/versions/" + snapshot.id + "/print/word"
  assert.equal((await editor.request.get(word)).status(), 200)
  assert.deepEqual(await listProjectAccess(pool, separate), [])
  const invitation = await issueProjectInvitation(pool, "synthetic-role-test-invitation-secret", separate, {
    id: randomUUID(), email: colleague.email, role: "editor",
  })
  assert(invitation)
  assert.equal((await listProjectInvitations(pool, separate)).length, 1)

  const initial = (await listOrganisationMembers(pool, scope)).find(member => member.id === granted.id)
  assert.equal(initial.roleEvent, "0")
  const initialForm = { accountId: granted.id, version: initial.version, roleEvent: initial.roleEvent }
  assert.equal(await changeOrganisationMemberRole(pool, editorScope, { ...initialForm, requestId: randomUUID(), role: "reader" }), "unavailable")
  assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, requestId: randomUUID(), role: "owner" }), "unavailable")
  const originalOwner = (await listOrganisationMembers(pool, scope)).find(member => member.id === scope.actorId)
  assert.equal(await changeOrganisationMemberRole(pool, scope, { accountId: scope.actorId, version: originalOwner.version,
    roleEvent: originalOwner.roleEvent, requestId: randomUUID(), role: "reader" }), "unavailable")
  assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, requestId: randomUUID(), role: "editor" }), "saved")
  assert.equal((await listMembershipRoleChanges(pool, scope, null)).events.length, 0)

  await owner.goto(members)
  const directory = owner.getByRole("table", { name: "Members", exact: true })
  const row = directory.getByRole("row").filter({ hasText: colleague.name })
  const ownerRow = directory.getByRole("row").filter({ hasText: "Browser Owner" })
  await ownerRow.getByRole("cell", { name: /^owner$/i }).waitFor()
  assert.equal(await ownerRow.getByText(/^Change role/).count(), 0)
  await row.getByText(`Change role for ${colleague.name}`, { exact: true }).click()
  const selection = row.getByLabel("New organisation role", { exact: true })
  assert.equal(await selection.inputValue(), "editor")
  assert.equal(await selection.getByRole("option", { name: /^owner$/i }).count(), 0)
  await selection.selectOption("reader")
  await button(row, "Save role").click()
  await row.getByRole("cell", { name: /^reader$/i }).waitFor()
  const historyRegion = owner.getByRole("region", { name: "Role change history", exact: true })
  await historyRegion.getByText(/^Previous role editor · New role reader$/i).waitFor()
  await historyRegion.getByText(`Changed role for ${colleague.name}`, { exact: true }).waitFor()
  assert.equal(await historyRegion.getByText(colleague.email, { exact: true }).count(), 0)

  const [recorded] = (await listMembershipRoleChanges(pool, scope, null)).events
  assert.deepEqual([recorded.affected, recorded.actor, recorded.previousRole, recorded.nextRole],
    [colleague.name, "Browser Owner", "editor", "reader"])
  assert.equal(recorded.joinedAt.toISOString(), initial.joinedAt.toISOString())
  const current = (await listOrganisationMembers(pool, scope)).find(member => member.id === granted.id)
  assert.equal(current.version, initial.version)
  assert.equal(current.roleEvent, recorded.id)
  assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, requestId: recorded.requestId, role: "reader" }), "saved")
  assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, requestId: recorded.requestId, role: "reviewer" }), "unavailable")
  assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, requestId: randomUUID(), role: "reviewer" }), "stale")
  assert.equal((await listMembershipRoleChanges(pool, scope, null)).events.length, 1)
  assert.deepEqual(await listMembershipRoleChanges(pool, editorScope, null), { events: [], earlier: null })
  assert.equal((await editor.request.get(members)).status(), 404)

  await editor.goto(contract)
  await editor.getByRole("heading", { name: "Synthetic role test agreement", exact: true, level: 1 }).waitFor()
  assert.equal((await editor.request.get(word)).status(), 404)
  await viewButton(editor, "Read").click()
  assert.equal(await viewMenu(editor).getByRole("menuitemradio", { name: "Write", exact: true }).count(), 0)
  await editor.keyboard.press("Escape")
  const readOnly = await readContract(pool, editorScope)
  assert.equal(readOnly.canEdit, false)
  assert.equal((await saveContract(pool, editorScope, { requestId: randomUUID(), base: readOnly.revision, draft: readOnly.draft })).status, "unavailable")
  const retained = (await listProjectAccess(pool, scope)).find(person => person.id === granted.id)
  assert(retained.grantVersion)
  assert.equal(retained.grantVersion, granted.grantVersion)
  assert.equal(retained.role, "reader")
  assert.equal((await listProjectInvitations(pool, separate)).length, 0)

  const currentForm = { ...initialForm, roleEvent: current.roleEvent }
  const competing = await Promise.all([
    changeOrganisationMemberRole(pool, scope, { ...currentForm, requestId: randomUUID(), role: "editor" }),
    changeOrganisationMemberRole(pool, scope, { ...currentForm, requestId: randomUUID(), role: "reviewer" }),
  ])
  assert.deepEqual(competing.sort(), ["saved", "stale"])
  let afterRace = (await listOrganisationMembers(pool, scope)).find(member => member.id === granted.id)
  if (afterRace.role !== "editor") {
    assert.equal(await changeOrganisationMemberRole(pool, scope, { ...initialForm, roleEvent: afterRace.roleEvent, requestId: randomUUID(), role: "editor" }), "saved")
    afterRace = (await listOrganisationMembers(pool, scope)).find(member => member.id === granted.id)
  }
  assert.equal(afterRace.role, "editor")
  assert.equal(await acceptProjectInvitation(pool, invitation.token, granted.id), null)
  assert.deepEqual(await listProjectAccess(pool, separate), [])
  const fresh = await issueProjectInvitation(pool, "synthetic-role-test-invitation-secret", separate, {
    id: randomUUID(), email: colleague.email, role: "editor",
  })
  assert(fresh)
  assert.deepEqual(await acceptProjectInvitation(pool, fresh.token, granted.id), {
    organisationId: scope.organisationId, projectId: separate.projectId,
  })
  assert.equal((await listProjectAccess(pool, separate)).length, 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
