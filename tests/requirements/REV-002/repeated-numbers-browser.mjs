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
import { recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { linkSnapshotSchedule, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const finding = "definitions:repeated-number"
const label = "Repeated clause number 2"

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: new URL(page.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const scheduling = { ...scope, contractId: randomUUID() }
  const project = page.url() + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const scheduleHref = project + "/contracts/" + scheduling.contractId
  assert(await createProject(pool, scope, scope.projectId, "Numbering fixture"))
  const draft = structuredClone(readDraft(null))
  draft.clauses.definitions.attrs = { title: "2. Copied title" }
  draft.clauses.payment.attrs = { title: "Clause 2 Imported fees" }
  for (const [created, title] of [[scope, "Numbered agreement"], [scheduling, "Numbered schedule"]]) {
    assert(await createContract(pool, created, title))
    assert.equal((await saveContract(pool, created, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  }
  const previous = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Copied numbers" })
  const schedule = await nameContractSnapshot(pool, scheduling, { id: randomUUID(), revision: 2, name: "Schedule numbering" })
  assert(previous && schedule)
  const linked = randomUUID()
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: previous.id }, linked, `${scheduling.contractId}:${schedule.id}`))

  await page.goto(contract)
  const editor = page.getByRole("region", { name: "Integrity check", exact: true })
  await openPanelTab(page, "Checks")
  await button(editor, "Check saved revision").click()
  const inline = editor.getByRole("list", { name: "Other headings using 2", exact: true })
  assert.equal(await inline.getByRole("link", { name: "2. Scope of services", exact: true }).getAttribute("href"), new URL(contract).pathname + "?revision=2&clause=services")
  const report = `${contract}/checks?snapshot=${previous.id}`
  await page.goto(report)
  const issue = page.locator(`[id="finding-${finding}"]`)
  await issue.getByText(label, { exact: true }).waitFor()
  for (const [name, clause] of [["2. Scope of services", "services"], ["4. Clause 2 Imported fees", "payment"]]) {
    assert.equal(await issue.getByRole("link", { name, exact: true }).getAttribute("href"), new URL(contract).pathname + `?revision=2&clause=${clause}`)
  }
  const markdown = await page.request.get(report.replace("/checks?", "/checks/report?"))
  assert.equal(markdown.status(), 200)
  const copy = await markdown.text()
  assert(copy.includes(label))
  assert(copy.includes(`[2. Scope of services](${contract}?revision=2&clause=services)`))
  const oldReport = await page.request.get(report.replace("/checks?", "/checks/report?") + "&rules=3")
  assert.equal(oldReport.status(), 200)
  assert(!(await oldReport.text()).includes(label))

  const latest = randomUUID()
  assert(await enqueueIntegrityRun(pool, scope, previous.id, latest, integrityCheck.clauses, [linked]))
  const earlierLease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 3)", [earlierLease])).rowCount, 0)
  const legacy = randomUUID()
  await withOrganisationWrite(pool, scope, client => client.query(`INSERT INTO crossclause.integrity_run
    (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id, rules_version, executor_version, checks)
    VALUES ($1, $2, $3, $4, $5, 2, $6, 3, 3, 1)`,
  [scope.organisationId, scope.projectId, scope.contractId, previous.id, legacy, scope.actorId]))
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 3)", [earlierLease])).rows[0].run_id, legacy)
  assert((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS accepted", [earlierLease])).rows[0].accepted)
  const tried = randomUUID()
  assert(await retryIntegrityRun(pool, scope, previous.id, legacy, tried))
  assert(await processIntegrityRun(pool))
  assert(await processIntegrityRun(pool))
  const runs = await listIntegrityRuns(pool, scope, previous.id)
  const current = runs.find(run => run.id === latest)
  const old = runs.find(run => run.id === tried)
  assert.deepEqual([current.rulesVersion, current.executorVersion], [4, 4])
  assert.deepEqual([old.rulesVersion, old.executorVersion], [3, 3])
  assert.equal(current.result.findings.filter(item => item.kind === "repeated-number").length, 1)
  assert.equal(old.result.findings.filter(item => item.kind === "repeated-number").length, 0)
  await page.reload()
  const scheduleResult = page.locator(`#check-run-${latest}`).getByRole("region", { name: "Schedule check results" })
  await scheduleResult.getByRole("link", { name: /Repeated clause number 2/ }).waitFor()
  assert.equal(await scheduleResult.getByRole("link", { name: "4. Clause 2 Imported fees", exact: true }).getAttribute("href"),
    new URL(scheduleHref).pathname + "?revision=2&clause=payment")

  assert(await unlinkSnapshotSchedule(pool, { ...scope, snapshotId: previous.id }, linked))
  const decision = { snapshotId: previous.id, finding, id: randomUUID(), replaces: null, outcome: "risk-accepted", reason: "Synthetic earlier decision" }
  assert.equal(await recordIntegrityDecision(pool, scope, decision), "saved")
  draft.clauses.payment.attrs = { title: "Imported fees" }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).revision, 3)
  const changed = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "One pasted label" })
  await page.goto(`${contract}/checks?snapshot=${changed.id}`)
  await issue.getByText(label, { exact: true }).waitFor()
  assert.equal(await issue.getByText(decision.reason, { exact: true }).count(), 0)
  draft.clauses.definitions.attrs = { title: "Definitions" }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft })).revision, 4)
  const corrected = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Corrected labels" })
  await page.goto(`${contract}/checks?snapshot=${corrected.id}`)
  await page.getByText(/All checked clauses contain content, internal references resolve/).waitFor()
  assert.equal(await issue.count(), 0)
  await page.goto(report)
  await issue.getByText(label, { exact: true }).waitFor()
  await issue.getByText(decision.reason, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
