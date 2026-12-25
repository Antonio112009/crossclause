// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createClauseNote, listContractNotes, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { changeOrganisationMemberRole, listOrganisationMembers, revokeOrganisationMember } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation } from "../../../src/server/project-invitations.ts"
import { createProject, renameProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { approveSnapshot, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { searchWorkspace } from "../../../src/server/workspace-search.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const pool = new Pool({ connectionString: db })
const adminUrl = new URL(db)
assert.equal(adminUrl.hostname, "127.0.0.1")
adminUrl.username = "postgres"
adminUrl.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminUrl.href })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })

try {
  const signedOut = async () => {
    const page = await (await browser.newContext()).newPage()
    page.setDefaultTimeout(7500)
    return page
  }
  const [owner, colleague, visitor] = await Promise.all([signedOut(), signedOut(), signedOut()])
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const second = { ...scope, projectId: randomUUID() }
  const third = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Granted role project"))
  assert(await createProject(pool, second, second.projectId, "Ungranted role project"))
  assert(await createProject(pool, third, third.projectId, "Project joined with a password"))
  assert(await createContract(pool, scope, "Synthetic roles agreement"))
  const { draft } = await readContract(pool, scope)
  const [clause] = draft.order
  draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text: "Marmalade wording." }] }]
  // An empty clause gives the checks a finding to decide.
  const blank = "clause-" + randomUUID()
  draft.order.push(blank)
  draft.clauses[blank] = { type: "doc", attrs: { title: "Unfinished terms" }, content: [{ type: "paragraph" }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const note = randomUUID()
  assert(await createClauseNote(pool, scope, { id: note, revision: 2, clause, reason: "client", body: "Internal question for the team." }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const people = project + "/people"
  const person = { email: "changing-permissions@example.test", name: "Synthetic permissions colleague", role: "editor", password }

  // An owner copies the link, and the pending list names the recipient, role and a 24-hour limit.
  await owner.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin })
  await owner.goto(people)
  const before = Date.now()
  const withdrawn = await createInvitationLink(owner, person)
  await button(owner, "Copy link").click()
  await owner.getByText("Link copied.", { exact: false }).waitFor()
  assert.equal(await owner.evaluate(() => navigator.clipboard.readText()), withdrawn)
  const secret = new URL(withdrawn).hash.slice(1)
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/)
  assert(!withdrawn.split("#")[0].includes(secret))
  const waiting = owner.getByRole("region", { name: "Pending invitations", exact: true }).getByRole("listitem").filter({ hasText: person.email })
  await waiting.getByText(/^editor$/i).waitFor()
  const lifetime = Date.parse(await waiting.locator("time").getAttribute("datetime")) - before
  assert(Math.abs(lifetime - 24 * 3_600_000) < 60_000, String(lifetime))
  const { rows: [stored] } = await admin.query("SELECT to_jsonb(invitation)::text AS row FROM crossclause.project_invitation AS invitation")
  assert(!stored.row.includes(secret))

  // A withdrawn or expired link creates no account, and neither does another address.
  const refused = async (page, link, details) => {
    // The secret follows the hash, so a new address needs a fresh document.
    await page.goto("about:blank")
    await page.goto(link)
    if (details) {
      await page.getByLabel("Invited email address", { exact: true }).fill(details.email)
      await page.getByLabel("Name", { exact: true }).fill(details.name)
      await page.getByLabel("New password", { exact: true }).fill(password)
      await button(page, "Create account and accept").click()
    } else await button(page, "Accept invitation").click()
    await page.getByRole("alert").getByText(/This invitation could not be accepted/).waitFor()
  }
  await button(waiting, "Revoke").click()
  await waiting.waitFor({ state: "hidden" })
  const requested = []
  visitor.on("request", request => requested.push(request.url()))
  await refused(visitor, withdrawn, person)
  assert(requested.length > 0 && requested.every(address => !address.split("#")[0].includes(secret)))
  const expired = await createInvitationLink(owner, person)
  await admin.query("UPDATE crossclause.project_invitation SET expires_at = now() - interval '1 second' WHERE revoked_at IS NULL")
  await refused(visitor, expired, person)
  await owner.reload()
  await owner.getByText("No pending invitations.", { exact: true }).waitFor()
  const reserved = await createInvitationLink(owner, { email: "someone-else@example.test", role: "reader" })
  await refused(visitor, reserved, person)
  assert.equal((await admin.query("SELECT FROM crossclause_auth.\"user\"")).rowCount, 1)
  assert.deepEqual(await listProjectAccess(pool, scope), [])

  await owner.reload()
  await registerColleague(owner, colleague, person)
  const used = await owner.getByLabel("Invitation for " + person.email, { exact: true }).inputValue()

  // A password-only account can join, but opening the organisation still follows its two-factor policy.
  await visitor.goto(origin + "/sign-in")
  await visitor.getByLabel("Email", { exact: true }).fill(person.email)
  await visitor.getByLabel("Password", { exact: true }).fill(password)
  await button(visitor, "Sign in").click()
  await visitor.waitForURL(/\/sign-in\/second-factor/)
  await owner.goto(workspace + "/projects/" + third.projectId + "/people")
  await visitor.goto(await createInvitationLink(owner, person))
  await button(visitor, "Accept invitation").click()
  await visitor.waitForURL(/\/sign-in\/second-factor/)
  assert.equal((await listProjectAccess(pool, third)).length, 1)
  await enrolFirstSession(colleague, { origin, ...person })
  // Once the account has a second factor, its older session cannot accept until it confirms one.
  await visitor.goto("about:blank")
  await visitor.goto(reserved)
  await visitor.getByRole("link", { name: "Finish signing in", exact: true }).waitFor()
  assert.equal(await button(visitor, "Accept invitation").count(), 0)
  await refused(colleague, used)
  await refused(colleague, reserved)
  const access = await listProjectAccess(pool, scope)
  assert.deepEqual(access.map(item => [item.email, item.role]), [[person.email, "editor"]])
  const member = { ...scope, actorId: access[0].id }
  assert.equal((await colleague.request.get(workspace + "/projects/" + second.projectId)).status(), 404)

  // Hold one real save from the editor. It is sent again after the role has changed.
  let direct
  await colleague.route(contract, async route => {
    const request = route.request()
    if (!request.headers()["next-action"]) return route.continue()
    if (request.postData()?.includes("Direct write.")) direct ??= { data: request.postDataBuffer(), headers: await request.allHeaders() }
    await route.abort("connectionreset")
  })
  await colleague.goto(contract)
  const text = colleague.getByTestId("canvas").getByText("Marmalade wording.", { exact: true })
  await text.click()
  await colleague.keyboard.press("End")
  await colleague.keyboard.type(" Direct write.")
  await colleague.getByText("Could not save", { exact: true }).first().waitFor()
  assert(direct)
  await colleague.close()
  const session = colleague.context().request
  const revision = async () => (await readContract(pool, scope)).revision
  const sendDirectWrite = () => session.post(contract, { data: direct.data, headers: Object.fromEntries(
    Object.entries(direct.headers).filter(([name]) => !name.startsWith(":") && !["cookie", "content-length", "host"].includes(name))) })
  assert.equal(await revision(), 2)

  const setRole = async role => {
    const current = (await listOrganisationMembers(pool, scope)).find(item => item.id === member.actorId)
    if (current.role !== role) assert.equal(await changeOrganisationMemberRole(pool, scope, {
      accountId: current.id, version: current.version, roleEvent: current.roleEvent, requestId: randomUUID(), role }), "saved")
  }
  const status = async (path, address = project) => (await session.get(address + path)).status()

  // Each attempt uses new records, so an earlier role's success never counts as a retry.
  async function attempts() {
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: await revision(), name: "Version for " + randomUUID() })
    assert(snapshot)
    const { findings: [finding] } = await readSnapshotIntegrity(pool, scope, snapshot.id)
    assert(finding)
    const { rows: [latest] } = await admin.query(`SELECT decision_id AS id FROM crossclause.integrity_finding_decision
      WHERE contract_id = $1 AND revision = $2 AND finding = $3 ORDER BY position DESC LIMIT 1`, [scope.contractId, snapshot.revision, finding.id])
    const current = await readContract(pool, member)
    const results = {
      read: current?.title === "Synthetic roles agreement" && await status("", contract) === 200,
      search: (await searchWorkspace(pool, member, null, { text: "Marmalade", phrase: false })).length > 0,
      edit: (await saveContract(pool, member, { requestId: randomUUID(), base: current.revision, draft: current.draft })).status !== "unavailable",
      create: Boolean(await createContract(pool, { ...member, contractId: randomUUID() }, "Agreement by a colleague")),
      tag: Boolean(await setContractTag(pool, member, "Tag " + randomUUID().slice(0, 8), true)),
      nameVersion: Boolean(await nameContractSnapshot(pool, member, { id: randomUUID(), revision: current.revision, name: "Colleague version" })),
      check: Boolean(await enqueueIntegrityRun(pool, member, snapshot.id, randomUUID(), 3)),
      exportCopy: await status(`/versions/${snapshot.id}/print/word`, contract) === 200,
      openDiscussions: (await listContractNotes(pool, member)).length > 0 && await status("/notes", contract) === 200,
      comment: Boolean(await createClauseNote(pool, member, { id: randomUUID(), revision: 2, clause, reason: "client", body: "Colleague note." })),
      reply: Boolean(await recordClauseActivity(pool, member, { noteId: note, id: randomUUID(), kind: "reply", body: "Colleague reply." })),
      propose: (await recordClauseProposal(pool, member, { id: randomUUID(), clause, revision: 2, range: { from: 1, to: 10 }, original: "Marmalade",
        replacement: "Preserve", reason: "Clearer.", expectedEffect: "None.", scenario: "", sources: [] })).status === "saved",
      resolveFinding: await recordIntegrityDecision(pool, member, { id: randomUUID(), snapshotId: snapshot.id, finding: finding.id,
        replaces: latest?.id ?? null, outcome: "confirmed", reason: "Checked by a colleague." }) === "saved",
      requestReview: Boolean(await submitSnapshotForReview(pool, member, snapshot.id)),
    }
    // Owners keep membership, settings and grants to themselves for every other role.
    const manage = [
      Boolean(await createProject(pool, member, randomUUID(), "Project by a colleague")),
      await renameProject(pool, member, 1, "Renamed by a colleague") === "saved",
      Boolean(await issueProjectInvitation(pool, "synthetic-roles-test-secret", member, { id: randomUUID(), email: "guest@example.test", role: "reader" })),
      (await listProjectAccess(pool, member)).length > 0,
      await revokeProjectAccess(pool, member, member.actorId, access[0].grantVersion),
      await changeOrganisationIsolation(pool, member, (await readOrganisationIsolation(pool, scope)).version, false) === "saved",
    ]
    for (const path of ["/people", "/settings"]) manage.push(await status(path) === 200)
    for (const path of ["/members", "/security", "/ownership", "/profile", "/bank-details"]) manage.push(await status(path, workspace) === 200)
    assert(manage.every(allowed => allowed === false), JSON.stringify(manage))
    assert.equal(await status("", workspace + "/projects/" + second.projectId), 404)
    return { snapshot, allowed: Object.keys(results).filter(name => results[name]).sort() }
  }

  const roles = {
    reader: ["read", "search"],
    reviewer: ["comment", "openDiscussions", "read", "reply", "resolveFinding", "search"],
    editor: ["check", "comment", "create", "edit", "exportCopy", "nameVersion", "openDiscussions", "propose", "read", "reply", "requestReview", "search", "tag"],
  }
  // The same signed-in session follows each change from its next request.
  for (const role of ["reviewer", "reader"]) {
    await setRole(role)
    const current = await revision()
    await sendDirectWrite()
    assert.equal(await revision(), current, role + " direct write")
    const { allowed, snapshot } = await attempts()
    assert.deepEqual(allowed, roles[role].toSorted(), role)
    assert.equal(await revision(), current)
    assert.equal(await approveSnapshot(pool, member, snapshot.id, "Approved without a request."), "unavailable")
  }
  await setRole("editor")
  await sendDirectWrite()
  assert.equal(await revision(), 3)
  const saved = await readContract(pool, scope)
  assert.match(JSON.stringify(saved.draft.clauses[clause]), /Direct write\./)
  const { allowed } = await attempts()
  assert.deepEqual(allowed, roles.editor.toSorted())

  // Removing the only grant leaves the membership and closes the project.
  const grant = (await listProjectAccess(pool, scope))[0]
  assert.equal(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion), true)
  assert.equal(await status(""), 404)
  assert.equal(await status("", contract), 404)
  assert.equal(await status("", workspace), 200)
  assert.equal((await searchWorkspace(pool, member, null, { text: "Marmalade", phrase: false })).length, 0)

  // Leaving the organisation keeps the colleague's name on earlier work.
  const leaving = (await listOrganisationMembers(pool, scope)).find(item => item.id === member.actorId)
  assert.equal(await revokeOrganisationMember(pool, scope, { accountId: leaving.id, version: leaving.version, requestId: randomUUID() }), true)
  assert.equal(await status("", workspace), 404)
  const { revisions } = await listContractRevisions(pool, scope)
  assert.equal(revisions.find(item => item.revision === 3).authorName, person.name)
  assert((await listContractNotes(pool, scope)).some(item => item.author === person.name))
  const decisions = await admin.query("SELECT DISTINCT author_name AS name FROM crossclause.integrity_finding_decision WHERE contract_id = $1", [scope.contractId])
  assert.deepEqual(decisions.rows, [{ name: person.name }])
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
