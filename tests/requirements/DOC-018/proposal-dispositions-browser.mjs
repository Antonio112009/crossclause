// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { decideClauseProposals } from "../../../src/server/clause-proposal-decisions.ts"
import { disposeClauseProposal } from "../../../src/server/clause-proposal-dispositions.ts"
import { readClauseProposals, readOpenClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const origin = process.env.CROSSCLAUSE_URL
const browser = await chromium.launch()

try {
  const [organisation] = await listOrganisations(pool, actorId)
  assert(organisation)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project for proposal lifecycle"))
  assert(await createContract(pool, scope, "Synthetic proposal lifecycle"))
  const draft = readDraft(null)
  const clause = "definitions"
  const original = "Business Day"
  const alternative = "Invoice date"
  draft.clauses.payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: alternative + " is agreed." }] }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  async function propose(replacement, target = clause, selected = original) {
    const id = randomUUID()
    const result = await recordClauseProposal(pool, scope, {
      id, clause: target, revision: 2, range: { from: 1, to: selected.length + 1 },
      original: selected, replacement, reason: "Synthetic purpose", expectedEffect: "Proposed deal wording.",
      scenario: "", sources: [],
    })
    assert.equal(result.status, "saved")
    return result
  }
  const first = await propose("Working Day")
  const second = await propose("Banking Day")
  const third = await propose("Trading Day")
  const elsewhere = await propose("Bill date", "payment", alternative)
  assert.deepEqual([first.number, second.number, third.number, elsewhere.number], [1, 2, 3, 4])
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: randomUUID(), revision: 2,
    choices: [{ id: first.id, status: "held" }] }), { status: "saved", revision: null })
  const held = await readOpenClauseProposals(pool, scope, { clause, revision: 2, before: null })
  assert.equal(held.entries.find(item => item.number === first.number)?.status, "held")

  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const contract = origin + "/workspace/" + scope.organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract + "?clause=definitions")
  await page.getByRole("button", { name: "Show proposal 1 on sheet", exact: true }).click()
  assert.equal(await page.getByTestId("canvas").locator('mark[data-proposal="1"]').textContent(), original)
  await page.goto(contract + "/proposals?clause=definitions")
  await page.getByRole("link", { name: "Manage proposal 1", exact: true }).click()
  const profile = page.locator("details").filter({ hasText: "Manage proposal 1" })
  await profile.locator("summary").click()
  await profile.getByLabel("Action", { exact: true }).selectOption("superseded")
  await profile.getByLabel("Reason", { exact: true }).fill("The second wording reflects the latest negotiation.")
  await profile.getByLabel("Replacement proposal number", { exact: true }).fill(String(elsewhere.number))
  const supersede = profile.getByRole("button", { name: "Supersede proposal", exact: true })
  await supersede.click()
  await profile.getByRole("alert").getByText(/later open proposal/).waitFor()
  await profile.getByLabel("Replacement proposal number", { exact: true }).fill(String(second.number))
  await supersede.click()
  const entry = page.locator("#proposal-1")
  await entry.getByText("Superseded", { exact: true }).waitFor()
  assert.equal(await entry.locator("del").textContent(), original)
  await entry.getByText("The second wording reflects the latest negotiation.", { exact: true }).waitFor()
  assert.equal(await entry.getByRole("link", { name: "Open replacement proposal 2", exact: true }).getAttribute("href"),
    new URL(contract).pathname + "/proposals?revision=2&clause=definitions&proposal=2#proposal-2")

  const withdraw = { id: third.id, requestId: randomUUID(), outcome: "withdrawn", successor: null, reason: "The issue is resolved." }
  assert.equal(await disposeClauseProposal(pool, scope, withdraw), "saved")
  assert.equal(await disposeClauseProposal(pool, scope, withdraw), "saved")
  assert.equal(await disposeClauseProposal(pool, scope, { ...withdraw, reason: "A conflicting retry." }), "conflict")
  assert.equal(await disposeClauseProposal(pool, scope, { ...withdraw, id: first.id, requestId: randomUUID() }), "conflict")
  assert.equal(await disposeClauseProposal(pool, scope, { ...withdraw, id: second.id, requestId: randomUUID(),
    outcome: "superseded", successor: third.number }), "conflict")
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: randomUUID(), revision: 2,
    choices: [{ id: third.id, status: "accepted" }] }), { status: "conflict", changed: [3], overlapping: [] })

  const open = await readOpenClauseProposals(pool, scope, { clause, revision: 2, before: null })
  assert.deepEqual(open.entries.map(item => item.number), [2])
  const replacement = { id: second.id, requestId: randomUUID(), outcome: "withdrawn", successor: null, reason: "The parties kept the original term." }
  assert.equal(await disposeClauseProposal(pool, scope, replacement), "saved")
  assert.deepEqual((await readOpenClauseProposals(pool, scope, { clause, revision: 2, before: null })).entries, [])
  const { entries } = await readClauseProposals(pool, scope, { clause })
  assert.deepEqual(entries.map(item => [item.number, item.status, item.dispositionReason]), [
    [3, "withdrawn", withdraw.reason], [2, "withdrawn", replacement.reason],
    [1, "superseded", "The second wording reflects the latest negotiation."],
  ])
  const withdrawn = entries.find(item => item.number === 3)
  assert.equal(withdrawn.status, "withdrawn")
  assert.equal(withdrawn.dispositionReason, withdraw.reason)
  assert.equal(withdrawn.dispositionAuthor, "Browser Owner")
  assert(withdrawn.dispositionAt instanceof Date)
  const head = await readContract(pool, scope)
  assert.equal(head.revision, 2)
  assert.equal(head.draft.clauses[clause].content[0].content[0].text, draft.clauses[clause].content[0].content[0].text)

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal(await disposeClauseProposal(pool, scope, { ...withdraw, id: elsewhere.id, requestId: randomUUID() }), "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
