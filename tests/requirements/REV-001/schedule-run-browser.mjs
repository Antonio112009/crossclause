// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { linkSnapshotSchedule, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })

function poolWithUnavailableRevision(contractId) {
  return {
    query: pool.query.bind(pool),
    async connect() {
      const client = await pool.connect()
      return {
        release: client.release.bind(client),
        async query(sql, values) {
          if (values?.[2] === contractId && sql.includes('r.draft, r.created_at AS "savedAt"')) {
            throw new Error("Synthetic schedule read failure")
          }
          return client.query(sql, values)
        },
      }
    },
  }
}

try {
  const page = await browser.newPage()
  const reader = await browser.newPage()
  for (const browserPage of [page, reader]) browserPage.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const base = {
    organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
  }
  assert(await createProject(pool, base, base.projectId, "Schedule run fixture"))
  const project = workspace + "/projects/" + base.projectId
  async function snapshot(title, name) {
    const scope = { ...base, contractId: randomUUID(), snapshotId: randomUUID() }
    assert(await createContract(pool, scope, title))
    assert(await nameContractSnapshot(pool, scope, { id: scope.snapshotId, revision: 1, name }))
    return scope
  }

  const agreement = await snapshot("Recorded agreement", "Agreement at signing")
  const chosen = await snapshot("Inspection schedule", "Original inspection terms")
  const omitted = await snapshot("Pricing schedule", "Original price sheet")
  const firstLink = randomUUID()
  const otherLink = randomUUID()
  assert(await linkSnapshotSchedule(pool, agreement, firstLink, chosen.contractId + ":" + chosen.snapshotId))
  assert(await linkSnapshotSchedule(pool, agreement, otherLink, omitted.contractId + ":" + omitted.snapshotId))
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, randomUUID(), 0, [randomUUID()]), false)

  const report = project + "/contracts/" + agreement.contractId + "/checks?snapshot=" + agreement.snapshotId
  const chosenHref = project + "/contracts/" + chosen.contractId
  const chosenClause = (await readContract(pool, chosen, 1)).draft.order[0]
  await page.goto(report)
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  const schedule = runs.getByRole("checkbox", { name: "Inspection schedule · Original inspection terms · Revision 1", exact: true })
  const otherSchedule = runs.getByRole("checkbox", { name: "Pricing schedule · Original price sheet · Revision 1", exact: true })
  await otherSchedule.waitFor()
  await runs.getByRole("checkbox", { name: "Empty clauses and unresolved references", exact: true }).uncheck()
  await runs.getByRole("checkbox", { name: "Missing starter sections", exact: true }).uncheck()
  await schedule.check()
  await button(runs, "Queue selected checks").click()
  await runs.getByText("queued", { exact: true }).waitFor()
  const [original] = await listIntegrityRuns(pool, agreement, agreement.snapshotId)
  assert.equal(original.checks, 0)
  assert.equal(original.executorVersion, 2)
  assert.deepEqual(original.scheduleInputs.map(item => [item.linkId, item.revision]), [[firstLink, 1]])
  const originalItem = runs.locator("#check-run-" + original.id)
  await originalItem.getByRole("link", { name: /Inspection schedule.*Revision 1/ }).waitFor()
  assert.equal(await originalItem.getByText(/Pricing schedule/).count(), 0)

  const draft = structuredClone((await readContract(pool, chosen, 1)).draft)
  draft.clauses[chosenClause].content[0].content = [{ type: "text", text: "Later inspection wording fills the empty clause." }]
  assert.equal((await saveContract(pool, chosen, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert(await unlinkSnapshotSchedule(pool, agreement, firstLink))
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, original.id, 0, [firstLink]), true)
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, randomUUID(), 0, [firstLink]), false)

  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 1)", [randomUUID()])).rowCount, 0)
  const lease = randomUUID()
  const claim = await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 2)", [lease])
  assert.equal(claim.rows[0].run_id, original.id)
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS accepted", [lease])).rows[0].accepted, true)
  await button(runs, "Refresh run status").click()
  await originalItem.getByText("failed", { exact: true }).waitFor()
  await button(originalItem, "Retry failed run").click()
  const retryItem = runs.getByRole("listitem").filter({ hasText: "Retry of failed run" })
  await retryItem.getByText("queued", { exact: true }).waitFor()
  assert.equal(await processIntegrityRun(pool), true)
  await button(runs, "Refresh run status").click()
  await retryItem.getByText("completed", { exact: true }).waitFor()
  const retrySchedule = retryItem.getByRole("region", { name: "Schedule check results", exact: true })
  const finding = retrySchedule.getByRole("link", { name: /^Empty clause/ })
  await finding.waitFor()
  assert.equal(new URL(await finding.getAttribute("href"), origin).href, chosenHref + "?revision=1&clause=" + chosenClause)
  await retrySchedule.getByText("Clauses checked · 1", { exact: true }).waitFor()
  const retry = (await listIntegrityRuns(pool, agreement, agreement.snapshotId)).find(run => run.retryOf === original.id)
  assert.deepEqual(retry.scheduleInputs, original.scheduleInputs)
  assert.equal(retry.result.schedules[0].findingCount, 1)
  assert.equal(retry.result.findings.length, 0)

  const newLink = randomUUID()
  assert(await linkSnapshotSchedule(pool, agreement, newLink, chosen.contractId + ":" + chosen.snapshotId))
  const partialId = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, partialId, integrityCheck.clauses, [newLink, otherLink]), true)
  assert.equal(await processIntegrityRun(poolWithUnavailableRevision(omitted.contractId)), true)
  await button(runs, "Refresh run status").click()
  const partialItem = runs.locator("#check-run-" + partialId)
  await partialItem.getByText("completed", { exact: true }).waitFor()
  const partialSchedules = partialItem.getByRole("region", { name: "Schedule check results", exact: true })
  await partialSchedules.getByText("Check failed", { exact: true }).waitFor()
  assert.equal(await partialSchedules.getByRole("link", { name: /^Empty clause/ }).count(), 1)
  const partial = (await listIntegrityRuns(pool, agreement, agreement.snapshotId)).find(run => run.id === partialId)
  assert.equal(partial.result.findings.length, 1)
  const normalized = new Map(partial.result.schedules.map(entry => [entry.linkId, entry.status]))
  assert.equal(normalized.get(newLink), "completed")
  assert.equal(normalized.get(otherLink), "failed")

  await page.goto(project + "/people")
  const colleague = { email: "schedule-run-reader@example.test", name: "Schedule run reader", role: "reader", password }
  await registerColleague(page, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  assert.equal((await reader.request.get(report)).status(), 404)
  const grant = (await listProjectAccess(pool, base)).find(item => item.email === colleague.email)
  assert(grant)
  const readerScope = { ...agreement, actorId: grant.id }
  assert.deepEqual(await listIntegrityRuns(pool, readerScope, agreement.snapshotId), [])
  assert.equal(await enqueueIntegrityRun(pool, readerScope, agreement.snapshotId, randomUUID(), 0, [newLink]), false)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
