// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { clauseWithParent } from "../../../src/lib/clause-hierarchy.ts"
import { readDraft } from "../../../src/lib/contract.ts"
import { decideClauseProposals, reviewClauseProposalChoices } from "../../../src/server/clause-proposal-decisions.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { readClauseRationale, readComparisonRationale } from "../../../src/server/clause-rationale.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { rationaleMarkdown, readRationaleReport } from "../../../src/server/rationale-report.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const origin = process.env.CROSSCLAUSE_URL
const browser = await chromium.launch()

try {
  const [organisation] = await listOrganisations(pool, actorId)
  assert(organisation)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project for compound decisions"))
  assert(await createContract(pool, scope, "Synthetic compound decisions"))
  const draft = readDraft(null)
  const clause = "definitions"
  const text = "The supplier will respond to a request during normal UK working hours."
  draft.clauses[clause] = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  async function propose(original, replacement, revision = 2, wording = text) {
    const id = randomUUID()
    const offset = wording.indexOf(original)
    assert(offset >= 0)
    const result = await recordClauseProposal(pool, scope, {
      id, clause, revision, range: { from: offset + 1, to: offset + 1 + original.length },
      original, replacement, reason: "Test change to " + original, expectedEffect: "Proposed deal wording.",
      scenario: "", sources: [{ reference: "Draft instructions", note: "A synthetic instruction." }],
    })
    assert.equal(result.status, "saved")
    return id
  }
  const first = await propose("supplier", "contractor")
  const second = await propose("respond", "reply")
  const third = await propose("normal UK", "published London")
  const fourth = await propose("hours", "times")
  const stale = await propose("request", "notice")
  const choices = [
    { id: first, status: "accepted" }, { id: second, status: "accepted" },
    { id: third, status: "held" }, { id: fourth, status: "accepted" },
  ]

  const moved = structuredClone(draft)
  moved.order.splice(0, 1)
  moved.order.splice(1, 0, clause)
  moved.clauses[clause] = clauseWithParent(moved.clauses[clause], "services")
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: moved })).status, "saved")
  assert.equal((await readComparisonRationale(pool, scope, 2, 3, [clause])).size, 0)
  assert.equal((await readClauseRationale(pool, scope, { clause, revision: 3 })).changed, false)
  const preview = await reviewClauseProposalChoices(pool, scope, 3, choices)
  assert.equal(preview.status, "ready")
  assert.deepEqual(preview.candidates.map(item => item.number), [1, 2, 3, 4])
  assert.equal((await readContract(pool, scope)).revision, 3)
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const contract = origin + "/workspace/" + scope.organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract + "?clause=definitions")
  const open = page.getByRole("region", { name: "Open wording proposals", exact: true })
  const toggle = open.getByRole("button", { name: "Show proposal 3 on sheet", exact: true })
  await toggle.click()
  const canvas = page.getByTestId("canvas")
  const highlight = canvas.locator('mark[data-proposal="3"]')
  const insertion = canvas.locator(".saved-proposal-insertion")
  assert.equal(await highlight.textContent(), "normal UK")
  assert.match(await insertion.textContent(), /published London$/)
  assert.equal(await toggle.getAttribute("aria-pressed"), "true")
  const savedText = await canvas.locator(".tiptap").evaluate(root => JSON.stringify(root.editor.getJSON()))
  assert.match(savedText, /normal UK working hours/)
  assert.doesNotMatch(savedText, /published London/)
  assert.equal((await readContract(pool, scope)).revision, 3)
  await page.emulateMedia({ media: "print" })
  await insertion.waitFor({ state: "hidden" })
  await page.emulateMedia({ media: "screen" })
  await toggle.click()
  await insertion.waitFor({ state: "detached" })
  await toggle.click()
  await highlight.waitFor()
  await page.getByTestId("canvas").locator('[data-clause="services"] p').first().click()
  await highlight.waitFor({ state: "detached" })
  await page.goto(contract + "/proposals?clause=definitions")
  for (const [number, decision] of [[1, "accepted"], [2, "accepted"], [3, "held"], [4, "accepted"]]) {
    await page.getByLabel("Decision for proposal " + number, { exact: true }).selectOption(decision)
  }
  await page.getByRole("button", { name: "Review selected decisions", exact: true }).click()
  const confirmation = page.getByRole("region", { name: "Confirm proposal decisions" })
  await confirmation.getByText("Proposal 1 · Definitions", { exact: true }).waitFor()
  await confirmation.getByText("Held", { exact: true }).waitFor()
  const impact = confirmation.locator('[data-proposal-impact="ready"]')
  await impact.waitFor()
  assert.equal(await impact.locator("[data-pi-changed]").count(), 1)
  assert.deepEqual(await impact.locator(".pi-change del").allTextContents(), ["supplier", "respond", "hours"])
  assert(!await impact.getByText("published London", { exact: true }).count())
  assert.equal((await readContract(pool, scope)).revision, 3)
  await confirmation.getByRole("button", { name: "Confirm decisions", exact: true }).click()
  await page.waitForURL(contract + "/proposals?clause=definitions#proposal-1")
  await page.locator("#proposal-3").getByText("Held", { exact: true }).waitFor()
  const actualBatch = await withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT batch_id AS id FROM crossclause.clause_proposal_decision
    WHERE (organisation_id, project_id, contract_id, proposal_id) = ($1, $2, $3, $4)
  `, [scope.organisationId, scope.projectId, scope.contractId, first])).rows[0].id)
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: actualBatch, revision: 3, choices: choices.toReversed() }),
    { status: "saved", revision: 4 })
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: actualBatch, revision: 3, choices: choices.slice(0, 2) }),
    { status: "stale" })
  const head = await readContract(pool, scope)
  assert.equal(head.revision, 4)
  assert.equal(head.draft.clauses[clause].content[0].content[0].text,
    "The contractor will reply to a request during normal UK working times.")
  assert.equal(head.draft.clauses[clause].attrs.parent, "services")
  const audit = await withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT proposal_number AS number, status, applied_revision AS revision, decision.author_name AS author
    FROM crossclause.clause_proposal_decision AS decision
    JOIN crossclause.clause_change_proposal AS proposal USING (organisation_id, project_id, contract_id, proposal_id)
    WHERE batch_id = $1 ORDER BY proposal_number
  `, [actualBatch])).rows)
  assert.deepEqual(audit.map(({ number, status, revision }) => [number, status, revision]),
    [[1, "accepted", 4], [2, "accepted", 4], [3, "held", null], [4, "accepted", 4]])
  assert(audit.every(row => row.author === "Browser Owner"))
  const recorded = (await readClauseRationale(pool, scope, { clause, revision: 4 })).entries
  assert.equal(recorded.filter(entry => entry.revision === 4 && entry.outcome === "change").length, 3)

  assert.deepEqual(recorded.filter(entry => entry.outcome === "change").map(entry => entry.origin.number).sort(), [1, 2, 4])
  const compared = await readComparisonRationale(pool, scope, 3, 4, [clause])
  assert.deepEqual(compared.get(clause).entries.map(entry => entry.origin.number).sort(), [1, 2, 4])
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Synthetic accepted wording" })
  const report = await readRationaleReport(pool, scope, snapshot.id)
  assert.match(rationaleMarkdown(report, origin), /\[Proposal 1\]\([^)]*revision=2&clause=definitions&proposal=1#proposal-1\)/)

  await page.goto(contract + "?clause=definitions")
  await open.getByText("Held", { exact: true }).waitFor()
  assert.equal(await open.getByRole("link", { name: "Proposal 1", exact: true }).count(), 0)
  assert.equal(await open.getByRole("button", { name: "Show proposal 3 on sheet", exact: true }).count(), 0)
  assert.equal(await open.getByRole("link", { name: "Proposal 3", exact: true }).getAttribute("href"),
    new URL(contract).pathname + "/proposals?revision=2&clause=definitions&proposal=3#proposal-3")
  const held = await reviewClauseProposalChoices(pool, scope, 4, [{ id: third, status: "held" }])
  assert.equal(held.status, "ready")
  const reject = { id: third, status: "rejected", reason: "The operating hours refer to an existing schedule." }
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: randomUUID(), revision: 4, choices: [reject] }),
    { status: "saved", revision: null })
  assert((await readClauseRationale(pool, scope, { clause, revision: 4 })).entries.some(entry =>
    entry.outcome === "declined" && entry.reason === reject.reason))
  assert(!(await readClauseRationale(pool, scope, { clause, revision: 2 })).entries.some(entry =>
    entry.outcome === "declined"))
  const rationalePage = contract + "/rationale?revision=4&clause=definitions"
  await page.goto(rationalePage)
  await page.getByRole("link", { name: "Proposal 3", exact: true }).click()
  await page.waitForURL(contract + "/proposals?revision=2&clause=definitions&proposal=3#proposal-3")
  await page.locator("#proposal-3").getByText("Rejected", { exact: true }).waitFor()
  assert.equal(await page.locator("#proposal-1").count(), 0)
  assert.deepEqual(await decideClauseProposals(pool, scope, { batchId: randomUUID(), revision: 4,
    choices: [{ id: stale, status: "accepted" }] }), { status: "conflict", changed: [5], overlapping: [] })

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal((await decideClauseProposals(pool, scope, { batchId: actualBatch, revision: 3, choices })).status, "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
