// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { readClauseProposals, readOpenClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const clause = "definitions"
const original = "Business Day"
const replacement = "Working Day"
const reason = "The parties use the same name for working days across the deal."
const expectedEffect = "Aligns the definition with the service schedule."
const scenario = "A deadline falls immediately after the bank holiday."
const sources = [{ reference: "Service schedule", note: "The next draft uses this name throughout." }]

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for wording proposals"))
  assert(await createContract(pool, scope, "Synthetic wording proposals"))
  const draft = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const proposals = contract + "/proposals"
  await owner.goto(contract)
  const editor = owner.getByTestId("canvas").locator(".tiptap")
  await editor.getByText(/^Business Day means/).waitFor()
  await editor.evaluate((root, length) => root.editor.commands.setTextSelection({ from: 2, to: 2 + length }), original.length)
  await button(owner, "Open commands").click()
  await button(owner.getByRole("dialog", { name: "Commands", exact: true }), "Propose wording for selection").click()
  await owner.waitForURL(proposals + "?clause=definitions&revision=2&from=1&to=13")
  assert.equal(await owner.locator("form mark").textContent(), original)
  await owner.getByLabel("Replacement wording", { exact: true }).fill(replacement)
  assert.equal(await owner.locator("form ins").textContent(), replacement)
  await owner.getByLabel("Reason", { exact: true }).fill(reason)
  await owner.getByLabel("Expected effect", { exact: true }).fill(expectedEffect)
  await owner.getByLabel("Scenario (optional)", { exact: true }).fill(scenario)
  await owner.getByText("Sources (optional)", { exact: true }).click()
  await owner.getByLabel("Source reference", { exact: true }).fill(sources[0].reference)
  await owner.getByLabel("Source note", { exact: true }).fill(sources[0].note)
  await button(owner, "Save proposal").click()
  await owner.waitForURL(proposals + "?revision=2&clause=definitions#proposal-1")
  const item = owner.locator("#proposal-1")
  await item.getByRole("heading", { name: "Proposal 1", exact: true }).waitFor()
  await item.getByText(sources[0].reference, { exact: true }).waitFor()
  await item.getByText(expectedEffect, { exact: true }).waitFor()
  await item.getByText(scenario, { exact: true }).waitFor()
  assert.match(await item.locator("footer").innerText(), /Browser Owner/)
  await item.getByText("Related clauses in revision 2", { exact: true }).click()
  assert((await item.getByRole("link", { name: /Delivery and acceptance/ }).getAttribute("href"))?.endsWith("?revision=2&clause=acceptance"))
  assert.equal((await readContract(pool, scope)).revision, 2)

  const latest = (actor = scope) => readClauseProposals(pool, actor, { clause })
  const { entries: [entry] } = await latest()
  assert(entry?.passage?.after.startsWith(" means"))
  const input = {
    id: entry.id, clause, revision: 2, range: { from: 1, to: 13 }, original, replacement, reason, expectedEffect, scenario, sources,
  }
  assert.deepEqual(await recordClauseProposal(pool, scope, input), { status: "saved", id: entry.id, number: 1 })
  assert.deepEqual(await recordClauseProposal(pool, scope, { ...input, reason: "A conflicting retry." }), { status: "conflict" })
  assert.deepEqual(await recordClauseProposal(pool, scope, { ...input, id: randomUUID(), original: "Changed term" }), { status: "conflict" })
  const concurrent = await Promise.all(["Trading Day", "Banking Day"].map(wording =>
    recordClauseProposal(pool, scope, { ...input, id: randomUUID(), replacement: wording })))
  assert.deepEqual(concurrent.map(result => result.number).sort(), [2, 3])
  assert.equal((await latest()).entries.length, 3)
  assert.equal((await readContract(pool, scope)).revision, 2)

  const moved = structuredClone(draft)
  const previous = moved.order.indexOf(clause)
  moved.order.splice(previous, 1)
  moved.order.push(clause)
  moved.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text: "The definition was rewritten." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: moved })).status, "saved")
  const history = proposals + "?clause=definitions"
  await owner.goto(contract + "?clause=definitions")
  await owner.getByRole("link", { name: "Wording proposals", exact: true }).click()
  await owner.waitForURL(history)
  assert.equal(await item.locator("del").textContent(), original)
  assert.equal(await item.getByRole("link", { name: "Saved revision 2", exact: true }).getAttribute("href"),
    new URL(contract).pathname + "?revision=2&clause=definitions")

  await owner.goto(project + "/people")
  for (const role of ["editor", "reviewer", "reader"]) {
    const page = await browser.newPage()
    page.setDefaultTimeout(7500)
    await registerColleague(owner, page, { name: "Proposal " + role, email: role + "@example.test", role, password })
    await page.close()
  }
  const access = await listProjectAccess(pool, scope)
  const actor = role => ({ ...scope, actorId: access.find(grant => grant.role === role).id })
  const editorScope = actor("editor")
  const reviewerScope = actor("reviewer")
  const readerScope = actor("reader")
  const forNewProposal = (changes = {}) => ({ ...input, id: randomUUID(), ...changes })
  assert.equal((await recordClauseProposal(pool, editorScope, forNewProposal())).status, "saved")
  assert.equal((await latest()).entries[0].author, "Proposal editor")
  assert.equal((await latest(reviewerScope)).entries.length, 4)
  assert.equal((await latest(readerScope)).entries.length, 0)
  assert.equal((await recordClauseProposal(pool, reviewerScope, forNewProposal())).status, "unavailable")
  assert.equal((await recordClauseProposal(pool, readerScope, forNewProposal())).status, "unavailable")
  await assert.rejects(pool.query("DELETE FROM crossclause.clause_change_proposal"), { code: "42501" })

  const openProposals = actor => readOpenClauseProposals(pool, actor, { clause, revision: 3, before: null })
  assert.equal((await openProposals(reviewerScope)).entries.length, 4)
  assert((await openProposals(reviewerScope)).entries.every(proposal => proposal.range === null))
  assert.equal(await openProposals(readerScope), null)
  const openResponse = await owner.request.get(proposals + "/open?clause=definitions&revision=3")
  assert.equal(openResponse.status(), 200)
  assert.equal(openResponse.headers()["cache-control"], "private, no-store")
  assert.equal((await openResponse.json()).entries.length, 4)
  assert.equal((await owner.request.get(proposals + "/open?clause=definitions&revision=2")).status(), 404)

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal((await latest(reviewerScope)).entries.length, 4)
  assert.equal((await recordClauseProposal(pool, scope, forNewProposal())).status, "unavailable")
  await owner.goto(proposals + "?clause=definitions&revision=2&from=1&to=13")
  await item.getByRole("heading", { name: "Proposal 1", exact: true }).waitFor()
  assert.equal(await button(owner, "Save proposal").count(), 0)
  const grant = access.find(person => person.role === "reviewer")
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  assert.equal((await latest(reviewerScope)).entries.length, 0)
  assert.equal(await openProposals(reviewerScope), null)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
