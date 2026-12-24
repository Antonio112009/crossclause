// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readClauseRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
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
const item = (page, text) => page.getByRole("listitem").filter({ has: page.getByText(text, { exact: true }) })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reviewer, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Fictional negotiation project"))
  assert(await createContract(pool, scope, "Fictional negotiation draft", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const original = await readContract(pool, scope)
  const clause = original.draft.order[1]
  assert(clause)

  async function saveWording(base, value) {
    const draft = structuredClone((await readContract(pool, scope)).draft)
    draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text: value }] }]
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).status, "saved")
  }
  await saveWording(1, "The client pays the balance within 14 days.")
  await saveWording(2, "The client pays the balance within 30 days.")
  const revision = 3
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name: "Agreed client wording" })
  assert(snapshot)
  const rationale = contract + "/rationale?revision=3&clause=" + encodeURIComponent(clause)
  await owner.goto(contract + "?clause=" + encodeURIComponent(clause))
  const open = owner.getByRole("link", { name: "Open clause rationale", exact: true })
  await open.click()
  await owner.waitForURL(rationale)
  await owner.getByRole("heading", { name: "Saved wording · Revision 3" }).waitFor()
  await owner.getByText("The client pays the balance within 30 days.", { exact: true }).waitFor()
  const missing = owner.getByText("This clause change has no recorded reason.", { exact: true })
  await missing.waitFor()
  await owner.getByText("Add rationale", { exact: true }).click()
  const reason = "The client requested the longer payment period during negotiation."
  const source = { reference: "Payment negotiation meeting", note: "The client confirmed a 30-day accounts cycle." }
  await owner.getByLabel("Reason", { exact: true }).fill(reason)
  await owner.getByText("Sources (optional)", { exact: true }).click()
  await owner.getByLabel("Source reference", { exact: true }).fill(source.reference)
  await owner.getByLabel("Source note", { exact: true }).fill(source.note)
  await button(owner, "Save rationale").click()
  const first = item(owner, reason)
  await first.getByText(source.reference, { exact: true }).waitFor()
  await first.getByText(source.note, { exact: true }).waitFor()
  await first.getByText("Sources recorded", { exact: true }).waitFor()
  assert.match(await first.locator("time").innerText(), /UTC$/)
  await missing.waitFor({ state: "hidden" })
  const latest = () => readClauseRationale(pool, scope, { clause, revision })
  const saved = (await latest()).entries[0]
  assert(saved)
  const originalInput = { id: saved.id, replaces: null, clause, revision, outcome: "change", reason, sources: [source] }
  assert.equal(await recordClauseRationale(pool, scope, originalInput), "saved")
  assert.equal((await latest()).entries.length, 1)
  assert.equal((await readContract(pool, scope)).revision, 3)

  await first.getByText("Correct or supersede", { exact: true }).click()
  const update = "The client confirmed the 30-day period in the meeting notes."
  await first.getByLabel("Reason", { exact: true }).fill(update)
  await button(first, "Save rationale").click()
  const corrected = item(owner, update)
  await corrected.getByText("Clause changed", { exact: true }).waitFor()
  await first.getByText("Earlier entry", { exact: true }).waitFor()
  assert.equal(await recordClauseRationale(pool, scope, {
    ...originalInput, id: randomUUID(), replaces: saved.id, reason: "A stale competing correction.",
  }), "conflict")
  await corrected.getByText("Correct or supersede", { exact: true }).click()
  await corrected.getByLabel("Decision", { exact: true }).selectOption("superseded")
  const superseded = "The agreement is being reconsidered at a later negotiation."
  await corrected.getByLabel("Reason", { exact: true }).fill(superseded)
  await button(corrected, "Save rationale").click()
  await item(owner, superseded).getByRole("heading", { name: "Superseded", exact: true }).waitFor()
  await missing.waitFor()
  assert.equal((await latest()).entries.length, 3)

  const current = await readContract(pool, scope)
  const moved = { ...current.draft, order: [clause, ...current.draft.order.filter(id => id !== clause)] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: moved })).status, "saved")
  await owner.goto(contract + "?clause=" + encodeURIComponent(clause))
  await open.click()
  await owner.getByRole("heading", { name: "Saved wording · Revision 4" }).waitFor()
  await item(owner, superseded).getByRole("link", { name: "Open revision 3", exact: true }).waitFor()
  await owner.getByRole("status").getByText("The change in revision 3 has no recorded reason.", { exact: false }).waitFor()
  const print = await owner.request.get(contract + "/versions/" + snapshot.id + "/print/content")
  assert.equal(print.status(), 200)
  const html = await print.text()
  assert.match(html, /The client pays the balance within 30 days/)
  assert(!html.includes(source.reference) && !html.includes(reason) && !html.includes(update))

  await owner.goto(project + "/people")
  for (const [page, role] of [[reviewer, "reviewer"], [reader, "reader"], [editor, "editor"]]) {
    const person = { name: "Rationale " + role, email: role + "@example.test", role, password }
    await registerColleague(owner, page, person)
    if (role !== "editor") await enrolFirstSession(page, { origin, ...person })
  }
  const colleagues = await listProjectAccess(pool, scope)
  const grant = colleagues.find(person => person.role === "reviewer")
  const editorGrant = colleagues.find(person => person.role === "editor")
  assert(grant && editorGrant)
  const reviewerScope = { ...scope, actorId: grant.id }
  const editorScope = { ...scope, actorId: editorGrant.id }

  const keepReason = "The parties kept the new deadline when the clause moved."
  assert.equal(await recordClauseRationale(pool, editorScope, {
    id: randomUUID(), replaces: null, clause, revision: 4, outcome: "keep", reason: keepReason, sources: [],
  }), "saved")
  await owner.goto(contract + "/rationale?revision=4&clause=" + encodeURIComponent(clause))
  const kept = item(owner, keepReason)
  await kept.getByRole("heading", { name: "Wording kept", exact: true }).waitFor()
  await kept.getByText("Judgement", { exact: true }).waitFor()
  assert.match(await kept.locator("footer").innerText(), /Rationale editor/)
  assert.equal((await readContract(pool, scope)).revision, 4)
  await reviewer.goto(rationale)
  await item(reviewer, update).getByText("Earlier entry", { exact: true }).waitFor()
  assert.equal(await reviewer.getByText("Add rationale", { exact: true }).count(), 0)
  assert.equal((await reader.request.get(rationale)).status(), 404)
  assert.equal(await recordClauseRationale(pool, reviewerScope, {
    ...originalInput, id: randomUUID(), outcome: "keep",
  }), "unavailable")
  await assert.rejects(pool.query("DELETE FROM crossclause.clause_rationale"), { code: "42501" })

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await owner.goto(rationale)
  await item(owner, reason).getByText("Earlier entry", { exact: true }).waitFor()
  assert.equal(await owner.getByText("Add rationale", { exact: true }).count(), 0)
  assert.equal(await recordClauseRationale(pool, scope, { ...originalInput, id: randomUUID(), outcome: "keep" }), "unavailable")
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  assert.equal((await reviewer.request.get(rationale)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
