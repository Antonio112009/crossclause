// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { decideClauseProposals } from "../../../src/server/clause-proposal-decisions.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { listContractEditGroups } from "../../../src/server/contract-edit-history.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  const proposer = await browser.newPage()
  owner.setDefaultTimeout(7500)
  reader.setDefaultTimeout(7500)
  proposer.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(), contractId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createProject(pool, scope, scope.projectId, "Proposal history project"))
  assert(await createContract(pool, scope, "Proposal history agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const versions = contract + "/versions?history=edits"
  const editor = { role: "editor", name: "Proposal author", email: "proposal-history-editor@example.test", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, proposer, editor)
  await enrolFirstSession(proposer, { origin, ...editor })
  const author = (await listProjectAccess(pool, scope)).find(row => row.email === editor.email)
  assert(author && author.id !== scope.actorId)
  const authorScope = { ...scope, actorId: author.id }

  const draft = readDraft(null)
  draft.clauses.services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Standard service is included." }] }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft, editorSessionId: randomUUID() })).revision, 2)
  const privateReason = "Private reason for the selected wording revision."
  const alternatives = [["definitions", "Business Day", "Working Day"], ["services", "Standard service", "Priority service"]]
  const accepted = []
  for (const [clause, original, replacement] of alternatives) {
    const id = randomUUID()
    assert.equal((await recordClauseProposal(pool, authorScope, { id, clause, revision: 2,
      range: { from: 1, to: original.length + 1 }, original, replacement, reason: privateReason,
      expectedEffect: "Synthetic effect.", sources: [], scenario: "",
    })).status, "saved")
    accepted.push({ id, status: "accepted" })
  }
  const held = randomUUID()
  assert.equal((await recordClauseProposal(pool, scope, {
    id: held, clause: "definitions", revision: 2, range: { from: 1, to: 13 }, original: "Business Day", replacement: "Trading Day",
    reason: "Fictional alternative.", expectedEffect: "A different definition.", sources: [], scenario: "",
  })).status, "saved")
  const batch = { batchId: randomUUID(), revision: 2, choices: [...accepted, { id: held, status: "held" }] }
  assert.deepEqual(await decideClauseProposals(pool, scope, batch), { status: "saved", revision: 3 })
  assert.deepEqual(await decideClauseProposals(pool, scope, batch), { status: "saved", revision: 3 })
  assert.deepEqual(await decideClauseProposals(pool, scope, {
    batchId: randomUUID(), revision: 3, choices: [{ id: held, status: "held" }],
  }), { status: "saved", revision: null })
  const acceptedWording = await readContract(pool, scope, 3)
  assert.equal((await saveContract(pool, scope, { requestId: batch.batchId, base: 2, draft: acceptedWording.draft })).status, "conflict")

  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Accepted wording copy" })
  assert(snapshot)
  const later = structuredClone(acceptedWording.draft)
  later.clauses.services.content[0].content[0].text = "Later service wording."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: later, editorSessionId: randomUUID() })).revision, 4)
  const groups = (await listContractEditGroups(pool, scope)).groups
  assert.deepEqual(groups.map(group => [group.firstRevision, group.lastRevision, group.proposalBatch]),
    [[4, 4, false], [3, 3, true], [2, 2, false]])
  assert.equal(groups[1].authorId, scope.actorId)

  await owner.goto(versions)
  const history = owner.getByRole("region", { name: "Edit history", exact: true })
  const entry = history.getByRole("listitem").filter({ hasText: "Accepted wording proposals" })
  assert.equal(await entry.count(), 1)
  await entry.getByText(/Browser Owner/).waitFor()
  assert.equal(await entry.locator("time").count(), 1)
  assert.match(await entry.locator("time").textContent(), /UTC$/)
  await entry.getByRole("link", { name: "View changes from revision 2 to 3", exact: true }).click()
  const exact = versions + "&compare=2&against=3#version-comparison-title"
  await owner.waitForURL(exact)
  const comparison = owner.getByRole("region", { name: "Revision 2 compared with 3", exact: true })
  await comparison.getByText(/Priority service/).first().waitFor()
  await comparison.getByText(privateReason, { exact: true }).first().waitFor()
  assert.equal(await comparison.getByText("Later service wording.", { exact: true }).count(), 0)

  const copy = await owner.request.get(contract + "/versions/" + snapshot.id + "/print/content")
  assert.equal(copy.status(), 200)
  const html = await copy.text()
  assert.match(html, /Priority service/)
  assert(!html.includes(privateReason) && !html.includes("Accepted wording proposals"))

  const colleague = { role: "reader", name: "Proposal history reader", email: "proposal-history-reader@example.test", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  await reader.goto(exact)
  const readerHistory = reader.getByRole("region", { name: "Edit history", exact: true })
  await readerHistory.getByText("Accepted wording proposals", { exact: true }).waitFor()
  const readerComparison = reader.getByRole("region", { name: "Revision 2 compared with 3", exact: true })
  await readerComparison.getByText(/Priority service/).first().waitFor()
  assert.equal(await readerComparison.getByText(privateReason, { exact: true }).count(), 0)
  assert.equal(await readerComparison.getByRole("link", { name: /Proposal [12]/ }).count(), 0)

  // Two people edit one clause, then one of them accepts a single proposal for it.
  const edit = async (actorScope, base, text) => {
    const next = structuredClone((await readContract(pool, scope)).draft)
    next.clauses.services.content[0].content[0].text = text
    assert.equal((await saveContract(pool, actorScope, { requestId: randomUUID(), base, draft: next, editorSessionId: randomUUID() })).revision, base + 1)
  }
  await edit(scope, 4, "Owner service wording.")
  await edit(authorScope, 5, "Editor service wording.")
  const single = randomUUID()
  assert.equal((await recordClauseProposal(pool, authorScope, { id: single, clause: "services", revision: 6,
    range: { from: 1, to: 7 }, original: "Editor", replacement: "Agreed", reason: privateReason,
    expectedEffect: "Synthetic effect.", sources: [], scenario: "",
  })).status, "saved")
  assert.deepEqual(await decideClauseProposals(pool, scope, {
    batchId: randomUUID(), revision: 6, choices: [{ id: single, status: "accepted" }],
  }), { status: "saved", revision: 7 })
  assert.deepEqual((await listContractEditGroups(pool, scope)).groups.slice(0, 3)
    .map(group => [group.firstRevision, group.lastRevision, group.authorId, group.clauseId, group.proposalBatch]), [
    [7, 7, scope.actorId, null, true], [6, 6, authorScope.actorId, "services", false], [5, 5, scope.actorId, "services", false],
  ])
  await reader.goto(versions)
  const attributed = readerHistory.getByRole("listitem")
  for (const [index, title, details] of [
    [0, "Accepted wording proposals", "Revision 7 · Browser Owner · Editor"],
    [1, "Scope of services", `Revision 6 · ${editor.name} · Editor`],
    [2, "Scope of services", "Revision 5 · Browser Owner · Editor"],
  ]) {
    await attributed.nth(index).getByText(title, { exact: true }).waitFor()
    await attributed.nth(index).getByText(details, { exact: true }).waitFor()
  }

  const grant = (await listProjectAccess(pool, scope)).find(row => row.role === "reader")
  assert(grant)
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  assert.equal((await reader.request.get(exact)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
