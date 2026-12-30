// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { manageLegalBookmarks } from "../../../src/server/legal-bookmarks.ts"
import {
  createOrganisation, listOrganisationMembers, listOrganisations, revokeOrganisationMember, withOrganisationRead, withOrganisationWrite,
} from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
// Only the disposable fixture operator can purge a project.
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const transport = mock.method(globalThis, "fetch", () => assert.fail("A bookmark must not make a request"))
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const bookmarks = (scope, action = { type: "list" }) => manageLegalBookmarks(pool, scope, action)
const empty = { status: "ok", items: [] }
const statute = {
  type: "add", url: "https://legislation.gov.uk:443/ukpga/1977/50/section/3#section-3",
  title: "  Section 3  ", note: "  Проверить условия  ",
}
const judgment = { type: "add", url: "https://caselaw.nationalarchives.gov.uk/uksc/2020/1", title: "Case", note: "" }

async function invite(owner, role, email) {
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Bookmark " + role, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const person = (await listProjectAccess(pool, owner)).find(member => member.email === email)
  return { ...owner, actorId: person.id, grantVersion: person.grantVersion }
}

async function unavailable(scope) {
  for (const action of [{ type: "list" }, statute, { type: "remove", id: randomUUID() }]) {
    assert.deepEqual(await bookmarks(scope, action), { status: "unavailable" })
  }
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other organisation"))
  for (const scope of [owner, other]) {
    assert(await createProject(pool, scope, scope.projectId, "Bookmark project"))
    assert(await createContract(pool, scope, "Bookmark agreement"))
  }
  const editor = await invite(owner, "editor", "editor@example.test")
  const colleague = await invite(owner, "editor", "colleague@example.test")
  await unavailable(await invite(owner, "reader", "reader@example.test"))
  await unavailable({ ...editor, organisationId: other.organisationId })
  await unavailable({ ...editor, contractId: randomUUID() })

  const invalidUrls = [
    "http://legislation.gov.uk/", "https://example.test/", "https://legislation.gov.uk.example.test/",
    "https://legislation.gov.uk@elsewhere.test/", "https://user:pass@legislation.gov.uk/",
    "https://@legislation.gov.uk/", "https://legislation.gov.uk:8443/", "https://legislation.gov.uk//example.test",
    "https://legislation.gov.uk/%2fexample.test", "https://legislation.gov.uk/a//b", "https://legislation.gov.uk/\\a",
    "https://legisla\ntion.gov.uk/", "https://legislation.gov.uk/a%0db", "https://legislation.gov.uk/" + "x".repeat(1000),
  ]
  for (const action of [
    ...invalidUrls.map(url => ({ ...statute, url })), { ...statute, title: " " }, { ...statute, title: "x".repeat(141) },
    { ...statute, note: "x".repeat(401) }, { ...statute, note: "a\0b" }, { ...statute, title: "a\tb" },
    { ...statute, actorId }, { type: "remove", id: "wrong" }, { type: "list", actorId }, null,
  ]) assert.deepEqual(await bookmarks(editor, action), { status: "invalid" }, JSON.stringify(action))
  assert.deepEqual(await bookmarks(editor), empty)

  const [saved, replay] = await Promise.all([bookmarks(editor, statute), bookmarks(editor, statute)])
  assert.deepEqual(replay, saved)
  const id = saved.items[0].id
  const url = "https://www.legislation.gov.uk/ukpga/1977/50/section/3#section-3"
  assert.deepEqual(saved, { status: "ok", items: [{ id, url, kind: "legislation", title: "Section 3", note: "Проверить условия" }] })
  assert.deepEqual(await bookmarks(editor, { ...statute, url, note: "Changed" }), { status: "duplicate" })
  assert.deepEqual(await bookmarks(editor), saved)
  const remove = { type: "remove", id }
  const directRemoval = scope => withOrganisationWrite(pool, scope, client => client.query(
    "DELETE FROM crossclause.contract_legal_bookmark WHERE bookmark_id = $1", [id]))
  for (const scope of [owner, colleague, other]) {
    assert.deepEqual(await bookmarks(scope), empty)
    assert.deepEqual(await bookmarks(scope, remove), empty)
    const hidden = await withOrganisationRead(pool, scope, client => client.query(
      "SELECT FROM crossclause.contract_legal_bookmark WHERE bookmark_id = $1", [id]))
    assert.equal(hidden.rowCount, 0)
    assert.equal((await directRemoval(scope)).rowCount, 0)
  }
  assert.deepEqual(await bookmarks(editor), saved)
  const separate = await bookmarks(other, judgment)
  assert.equal(separate.items[0].kind, "judgment")
  const personal = await bookmarks(colleague, { ...statute, note: "Colleague's copy" })
  assert.notEqual(personal.items[0].id, id)
  assert.deepEqual(await bookmarks(editor), saved)

  // The final slot cannot be allocated twice, even from concurrent requests.
  const full = { ...owner, contractId: randomUUID() }
  assert(await createContract(pool, full, "Full list"))
  await withOrganisationWrite(pool, full, client => client.query(`
    INSERT INTO crossclause.contract_legal_bookmark (organisation_id, project_id, contract_id, slot, url, title, note)
    SELECT $1::uuid, $2::uuid, $3::uuid, n, 'https://www.legislation.gov.uk/ukpga/2020/' || n, 'Fixture ' || n, ''
    FROM generate_series(1, 99) AS n
  `, [organisationId, full.projectId, full.contractId]))
  const inputs = [statute, judgment]
  const attempts = await Promise.all(inputs.map(input => bookmarks(full, input)))
  assert.deepEqual(attempts.map(result => result.status).sort(), ["limit", "ok"])
  const accepted = attempts.findIndex(result => result.status === "ok")
  const hundred = attempts[accepted]
  assert.equal(hundred.items.length, 100)
  assert.deepEqual(await bookmarks(full, inputs[accepted]), hundred)
  const discard = { type: "remove", id: hundred.items[0].id }
  assert.equal((await bookmarks(full, discard)).items.length, 99)
  const replaced = await bookmarks(full, inputs[1 - accepted])
  assert.equal(replaced.items.length, 100)
  assert.deepEqual(await bookmarks(full, discard), replaced)
  assert.deepEqual(await bookmarks(owner), empty)
  assert.equal((await readContract(pool, owner)).revision, 1)

  process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
  await unavailable(editor)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.deepEqual(await bookmarks(editor), saved)
  for (const action of [remove, judgment]) assert.deepEqual(await bookmarks(editor, action), { status: "unavailable" })
  assert.equal((await directRemoval(editor)).rowCount, 0)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.deepEqual(await bookmarks(editor), saved)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  await unavailable(editor)
  assert.equal((await directRemoval(editor)).rowCount, 0)
  const member = (await listOrganisationMembers(pool, owner)).find(person => person.id === colleague.actorId)
  assert(await revokeOrganisationMember(pool, owner, { accountId: member.id, requestId: randomUUID(), version: member.version }))
  await unavailable(colleague)

  const purged = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
    FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, owner.projectId])
  assert.equal(purged.rows[0].done, true)
  const deleted = await admin.query("SELECT FROM crossclause.contract_legal_bookmark WHERE organisation_id = $1", [organisationId])
  assert.equal(deleted.rowCount, 0)
  assert.deepEqual(await bookmarks(other), separate)
  assert.equal(transport.mock.callCount(), 0)
} finally {
  transport.mock.restore()
  await pool.end()
  await admin.end()
}
