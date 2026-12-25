// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun, retryIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { approveSnapshot, listSnapshotReviewRequests, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const unfilled = "Unfilled drafting field"
const accepted = "The parties use a separate confidentiality undertaking."
const approval = "The review is complete."
const reviewHeading = "5. Confidentiality"

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Drafting fields project"))
  assert(await createContract(pool, scope, "Synthetic drafting fields agreement"))
  const draft = structuredClone(readDraft(null))
  draft.clauses.payment.content = [{ type: "paragraph", content: [{ type: "text", text: "The agreed price is [[Price]]." }] }]
  draft.clauses.confidentiality.content = [{ type: "paragraph" }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Open drafting field" })
  assert(snapshot)
  const decision = { snapshotId: snapshot.id, finding: "confidentiality:empty-clause", replaces: null, outcome: "risk-accepted", reason: accepted }
  const oldDecision = randomUUID()
  assert.equal(await recordIntegrityDecision(pool, scope, { ...decision, id: oldDecision, rulesVersion: 2 }), "saved")
  assert.equal((await readSnapshotIntegrity(pool, scope, snapshot.id)).decisions.size, 0)
  assert.equal((await readSnapshotIntegrity(pool, scope, snapshot.id, { rulesVersion: 2 })).decisions.get(decision.finding)[0].id, oldDecision)

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  const inlineCheck = page.getByRole("region", { name: "Integrity check", exact: true })
  await openPanelTab(page, "Checks")
  await button(inlineCheck, "Check saved revision").click()
  const inlineField = inlineCheck.getByRole("listitem").filter({ hasText: unfilled })
  await inlineField.getByText("Price", { exact: true }).waitFor()
  const clausePath = new URL(contract).pathname + "?revision=2&clause=payment"
  assert.equal(await inlineField.getByRole("link").getAttribute("href"), clausePath)

  const current = randomUUID()
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, current, integrityCheck.clauses))
  const oldLease = randomUUID()
  const legacyClaim = () => pool.query("SELECT run_id AS id FROM crossclause.claim_integrity_run($1, 1)", [oldLease])
  assert.equal((await legacyClaim()).rowCount, 0)
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 2)", [randomUUID()])).rowCount, 0)
  const legacy = randomUUID()
  assert.equal(await withOrganisationWrite(pool, scope, async client => (await client.query(`
    INSERT INTO crossclause.integrity_run
      (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id, rules_version, executor_version, checks)
    VALUES ($1, $2, $3, $4, $5, 2, $6, 2, 1, 1)
  `, [scope.organisationId, scope.projectId, scope.contractId, snapshot.id, legacy, scope.actorId])).rowCount), 1)
  assert.equal((await legacyClaim()).rows[0].id, legacy)
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS saved", [oldLease])).rows[0].saved, true)
  assert((await listIntegrityRuns(pool, scope, snapshot.id)).find(run => run.id === legacy).retryable)
  const retry = randomUUID()
  assert(await retryIntegrityRun(pool, scope, snapshot.id, legacy, retry))
  assert(await retryIntegrityRun(pool, scope, snapshot.id, legacy, retry))
  assert(await processIntegrityRun(pool))
  assert(await processIntegrityRun(pool))
  assert.equal(await processIntegrityRun(pool), false)
  const runs = await listIntegrityRuns(pool, scope, snapshot.id)
  assert.equal(runs.length, 3)
  assert.deepEqual(runs.find(run => run.id === retry).result.findings.map(finding => finding.kind), ["empty-clause"])
  const latestRun = runs.find(run => run.id === current)
  assert.deepEqual([latestRun.rulesVersion, latestRun.executorVersion], [4, 4])
  assert.deepEqual(latestRun.result.findings.find(finding => finding.kind === "unfilled-field").fields, ["Price"])

  const checkPath = contract + "/checks?snapshot=" + snapshot.id
  await page.goto(checkPath)
  const v3Findings = page.getByRole("region", { name: "Findings", exact: true })
  const field = v3Findings.getByRole("listitem").filter({ hasText: unfilled })
  await field.getByText("Price", { exact: true }).waitFor()
  await field.getByText("Action required", { exact: true }).waitFor()
  assert.equal(await field.getByRole("link", { name: /Open .*Fees and payment/ }).getAttribute("href"), clausePath)
  const completed = page.locator("#check-run-" + current)
  await completed.getByText("2 findings", { exact: true }).click()
  await completed.getByText("Price", { exact: true }).waitFor()
  const currentMarkdown = await page.request.get(checkPath.replace("/checks?", "/checks/report?"))
  assert.equal(currentMarkdown.status(), 200)
  const markdown = await currentMarkdown.text()
  assert(markdown.includes("- Integrity rules version: 4"))
  assert(markdown.includes(origin + clausePath))
  assert(markdown.includes("Unfilled fields: Price"))
  await page.getByRole("link", { name: "Open rules version 2", exact: true }).click()
  await page.waitForURL(checkPath + "&rules=2")
  await v3Findings.getByText(accepted, { exact: true }).waitFor()
  assert.equal(await v3Findings.getByText(unfilled, { exact: true }).count(), 0)
  const exportLink = page.getByRole("link", { name: "Download Markdown report", exact: true })
  const oldMarkdownUrl = new URL(await exportLink.getAttribute("href"), origin).href
  const olderMarkdown = await page.request.get(oldMarkdownUrl)
  assert.equal(olderMarkdown.status(), 200)
  const olderContent = await olderMarkdown.text()
  assert(olderContent.includes("- Integrity rules version: 2"))
  assert(olderContent.includes(accepted))
  assert(!olderContent.includes(unfilled))
  assert.equal((await page.request.get(oldMarkdownUrl + "&rules=3")).status(), 404)

  assert(await submitSnapshotForReview(pool, scope, snapshot.id))
  for (const finding of [decision.finding, "payment:unfilled-field"]) {
    assert.equal(await recordIntegrityDecision(pool, scope, { ...decision, finding, id: randomUUID() }), "saved")
  }
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, approval), "findings")
  assert.equal(await withOrganisationWrite(pool, scope, async client => (await client.query(`
    INSERT INTO crossclause.snapshot_review_return
      (organisation_id, project_id, contract_id, revision, author_id, author_name, reason, outcome, rules_version, approval_exceptions)
    SELECT $1, $2, $3, 2, account_id, display_name, $5, 'approved', 2, $6::jsonb
    FROM crossclause.account WHERE account_id = $4
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, approval, JSON.stringify([
    { finding: decision.finding, decision: oldDecision, label: "Empty clause", heading: reviewHeading },
  ])])).rowCount), 1)
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, approval), "saved")
  assert.equal(await approveSnapshot(pool, scope, snapshot.id, "A different approval."), "conflict")
  assert.equal((await listSnapshotReviewRequests(pool, scope)).get(2).rulesVersion, 2)
  await page.goto(contract + "/versions#snapshot-" + snapshot.id)
  const snapshotRow = page.locator("#snapshot-" + snapshot.id)
  await snapshotRow.getByText("Accepted risks at approval (1)", { exact: true }).click()
  const historicalRisk = snapshotRow.getByRole("link", { name: /^Empty clause/ })
  await historicalRisk.click()
  await page.waitForURL(checkPath + "&rules=2#" + encodeURIComponent("finding-" + decision.finding))
  await page.getByText(accepted, { exact: true }).waitFor()

  draft.clauses.payment.content[0].content[0].text = "The agreed price is £100."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).status, "saved")
  await page.goto(contract)
  await openPanelTab(page, "Checks")
  await button(inlineCheck, "Check saved revision").click()
  await inlineCheck.getByText("Empty clause", { exact: true }).waitFor()
  assert.equal(await inlineCheck.getByText(unfilled, { exact: true }).count(), 0)
  await page.goto(checkPath)
  await field.getByText("Price", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
