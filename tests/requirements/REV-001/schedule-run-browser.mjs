// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun, retryIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { linkSnapshotSchedule, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })

function poolWithScheduleReadErrors(failedContract, unavailableContract) {
  return {
    query: pool.query.bind(pool),
    async connect() {
      const client = await pool.connect()
      return {
        release: client.release.bind(client),
        async query(sql, values) {
          if (sql.includes('r.draft, r.created_at AS "savedAt"')) {
            if (values?.[2] === failedContract) throw new Error("Synthetic schedule read failure")
            if (values?.[2] === unavailableContract) return { rows: [] }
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
  async function snapshot(title, name, wording) {
    const scope = { ...base, contractId: randomUUID(), snapshotId: randomUUID() }
    assert(await createContract(pool, scope, title))
    let revision = 1
    if (wording) {
      const { draft } = await readContract(pool, scope)
      draft.clauses[draft.order[0]].content[0].content = [{ type: "text", text: wording }]
      const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
      assert.equal(saved.status, "saved")
      revision = saved.revision
    }
    assert(await nameContractSnapshot(pool, scope, { id: scope.snapshotId, revision, name }))
    return { ...scope, revision }
  }

  const agreement = await snapshot("Recorded agreement", "Agreement at signing")
  const chosen = await snapshot("Inspection schedule", "Original inspection terms")
  const omitted = await snapshot("Pricing schedule", "Original price sheet", "The schedule price is [[Schedule price]].")
  const firstLink = randomUUID()
  const otherLink = randomUUID()
  assert(await linkSnapshotSchedule(pool, agreement, firstLink, chosen.contractId + ":" + chosen.snapshotId))
  assert(await linkSnapshotSchedule(pool, agreement, otherLink, omitted.contractId + ":" + omitted.snapshotId))
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, randomUUID(), 0, [randomUUID()]), false)

  const report = project + "/contracts/" + agreement.contractId + "/checks?snapshot=" + agreement.snapshotId
  const chosenHref = project + "/contracts/" + chosen.contractId
  const chosenClause = (await readContract(pool, chosen, 1)).draft.order[0]
  assert.deepEqual(await listIntegrityRuns(pool, agreement, agreement.snapshotId), [])
  await page.goto(report)
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  const schedule = runs.getByRole("checkbox", { name: "Inspection schedule · Original inspection terms · Revision 1", exact: true })
  const otherSchedule = runs.getByRole("checkbox", { name: "Pricing schedule · Original price sheet · Revision 2", exact: true })
  await otherSchedule.waitFor()
  await runs.getByRole("checkbox", { name: "Empty clauses, unresolved references, unfilled fields and repeated numbers", exact: true }).uncheck()
  await runs.getByRole("checkbox", { name: "Missing starter sections", exact: true }).uncheck()
  await schedule.check()
  await button(runs, "Queue selected checks").click()
  await runs.getByText("queued", { exact: true }).waitFor()
  const [original] = await listIntegrityRuns(pool, agreement, agreement.snapshotId)
  assert.equal(original.checks, 0)
  assert.deepEqual([original.rulesVersion, original.executorVersion, original.parametersVersion], [4, 4, 1])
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

  for (const previousExecutor of [1, 2, 3]) {
    const claim = await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, $2)", [randomUUID(), previousExecutor])
    assert.equal(claim.rowCount, 0)
  }
  const lease = randomUUID()
  const claim = await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 4)", [lease])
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
  const unavailable = await snapshot("Unavailable schedule", "Recorded unavailable terms")
  const unavailableLink = randomUUID()
  assert(await linkSnapshotSchedule(pool, agreement, unavailableLink, unavailable.contractId + ":" + unavailable.snapshotId))
  const partialId = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, partialId, integrityCheck.clauses,
    [newLink, otherLink, unavailableLink]), true)
  assert.equal(await processIntegrityRun(poolWithScheduleReadErrors(omitted.contractId, unavailable.contractId)), true)
  await button(runs, "Refresh run status").click()
  const partialItem = runs.locator("#check-run-" + partialId)
  await partialItem.getByText("completed", { exact: true }).waitFor()
  const partialSchedules = partialItem.getByRole("region", { name: "Schedule check results", exact: true })
  await partialSchedules.getByText("Check failed", { exact: true }).waitFor()
  await partialSchedules.getByText("Schedule result unavailable", { exact: true }).waitFor()
  assert.equal(await partialSchedules.getByRole("link", { name: /^Empty clause/ }).count(), 1)
  const partial = (await listIntegrityRuns(pool, agreement, agreement.snapshotId)).find(run => run.id === partialId)
  assert.equal(partial.result.findings.length, 1)
  const normalized = new Map(partial.result.schedules.map(entry => [entry.linkId, entry.status]))
  assert.equal(normalized.get(newLink), "completed")
  assert.equal(normalized.get(otherLink), "failed")
  assert.equal(normalized.get(unavailableLink), "unavailable")
  assert.equal(partial.retryable, true)

  const insertAlteredRetry = (checks, links) => withOrganisationWrite(pool, agreement, client => client.query(`
    INSERT INTO crossclause.integrity_run
      (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
       rules_version, executor_version, checks, retry_of, schedule_links)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
  `, [agreement.organisationId, agreement.projectId, agreement.contractId, agreement.snapshotId, randomUUID(),
    partial.revision, agreement.actorId, partial.rulesVersion, partial.executorVersion, checks, partial.id, links]))
  await assert.rejects(insertAlteredRetry(0, [newLink]), { code: "42501" })
  await assert.rejects(insertAlteredRetry(0, [unavailableLink, otherLink].sort()), { code: "42501" })
  await assert.rejects(insertAlteredRetry(integrityCheck.clauses, [otherLink]), { code: "42501" })

  const latestPriceRun = randomUUID()
  assert(await enqueueIntegrityRun(pool, agreement, agreement.snapshotId, latestPriceRun, 0, [otherLink]))
  const oldPriceRun = randomUUID()
  assert.equal(await withOrganisationWrite(pool, agreement, async client => (await client.query(
    "INSERT INTO crossclause.integrity_run " +
    "(organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id, rules_version, executor_version, checks, schedule_links) " +
    "VALUES ($1, $2, $3, $4, $5, 1, $6, 2, 2, 0, $7)",
    [agreement.organisationId, agreement.projectId, agreement.contractId, agreement.snapshotId, oldPriceRun, agreement.actorId, [otherLink]],
  )).rowCount), 1)
  const oldLease = randomUUID()
  const claimOld = await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 2)", [oldLease])
  assert.equal(claimOld.rows[0].run_id, oldPriceRun)
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS accepted", [oldLease])).rows[0].accepted, true)
  assert((await listIntegrityRuns(pool, agreement, agreement.snapshotId)).find(run => run.id === oldPriceRun).retryable)
  assert(await unlinkSnapshotSchedule(pool, agreement, otherLink))
  const oldPriceRetry = randomUUID()
  assert(await retryIntegrityRun(pool, agreement, agreement.snapshotId, oldPriceRun, oldPriceRetry))
  assert(await retryIntegrityRun(pool, agreement, agreement.snapshotId, oldPriceRun, oldPriceRetry))
  assert(await processIntegrityRun(pool))
  assert(await processIntegrityRun(pool))
  assert.equal(await processIntegrityRun(pool), false)
  const priceRuns = await listIntegrityRuns(pool, agreement, agreement.snapshotId)
  const latestPrice = priceRuns.find(run => run.id === latestPriceRun)
  const historicalPrice = priceRuns.find(run => run.id === oldPriceRetry)
  assert.deepEqual([latestPrice.rulesVersion, latestPrice.executorVersion, latestPrice.parametersVersion], [4, 4, 1])
  assert.deepEqual([historicalPrice.rulesVersion, historicalPrice.executorVersion, historicalPrice.parametersVersion], [2, 2, 1])
  assert.equal(historicalPrice.scheduleInputs[0].revision, omitted.revision)
  assert.equal(historicalPrice.result.schedules[0].findingCount, 0)
  assert.deepEqual(latestPrice.result.schedules[0].findings[0].fields, ["Schedule price"])

  await button(runs, "Refresh run status").click()
  const priceSchedule = runs.locator("#check-run-" + latestPriceRun).getByRole("region", { name: "Schedule check results" })
  const priceFinding = priceSchedule.getByRole("link", { name: /^Unfilled drafting field/ })
  await priceSchedule.getByText("Schedule price", { exact: true }).waitFor()
  const omittedClause = (await readContract(pool, omitted, omitted.revision)).draft.order[0]
  assert.equal(new URL(await priceFinding.getAttribute("href"), origin).href,
    project + "/contracts/" + omitted.contractId + "?revision=" + omitted.revision + "&clause=" + omittedClause)

  const updatedPrice = await readContract(pool, omitted)
  updatedPrice.draft.clauses[omittedClause].content[0].content = [{ type: "text", text: "The new price has been filled in." }]
  assert.equal((await saveContract(pool, omitted, { requestId: randomUUID(), base: updatedPrice.revision, draft: updatedPrice.draft })).status, "saved")
  await button(partialItem, "Retry failed schedule checks").click()
  const partialRetryItem = runs.getByRole("listitem").filter({ hasText: "Retry of failed schedule checks" })
  await partialRetryItem.getByText("queued", { exact: true }).waitFor()
  assert.equal(await partialRetryItem.getByRole("link", { name: "Retry of failed schedule checks", exact: true }).getAttribute("href"),
    "#check-run-" + partial.id)
  assert.equal(await button(partialItem, "Retry failed schedule checks").count(), 0)
  const attempted = (await listIntegrityRuns(pool, agreement, agreement.snapshotId)).find(run => run.retryOf === partial.id)
  assert.equal(attempted.checks, 0)
  assert.deepEqual([attempted.revision, attempted.rulesVersion, attempted.executorVersion, attempted.parametersVersion],
    [partial.revision, partial.rulesVersion, partial.executorVersion, partial.parametersVersion])
  assert.deepEqual(attempted.scheduleInputs.map(input => [input.linkId, input.revision]), [[otherLink, omitted.revision]])
  assert(await retryIntegrityRun(pool, agreement, agreement.snapshotId, partial.id, randomUUID()))
  assert(await retryIntegrityRun(pool, agreement, agreement.snapshotId, partial.id, attempted.id))
  assert(await processIntegrityRun(pool))
  assert.equal(await processIntegrityRun(pool), false)
  await button(runs, "Refresh run status").click()
  await partialRetryItem.getByText("completed", { exact: true }).waitFor()
  const retriedSchedule = partialRetryItem.getByRole("region", { name: "Schedule check results", exact: true })
  await retriedSchedule.getByText("Schedule price", { exact: true }).waitFor()
  assert.equal(await retriedSchedule.getByText(/Inspection schedule|Unavailable schedule/).count(), 0)
  await partialSchedules.getByText("Check failed", { exact: true }).waitFor()
  assert.equal(await partialSchedules.getByRole("link", { name: /^Empty clause/ }).count(), 1)
  const allRuns = await listIntegrityRuns(pool, agreement, agreement.snapshotId)
  assert.deepEqual(allRuns.find(run => run.id === partial.id).result, partial.result)
  assert.equal(allRuns.filter(run => run.retryOf === partial.id).length, 1)
  assert.equal(allRuns.find(run => run.id === attempted.id).result.checkedClauses, null)
  assert.deepEqual(allRuns.find(run => run.id === attempted.id).result.schedules.map(item => item.status), ["completed"])
  assert.equal(await retryIntegrityRun(pool, agreement, agreement.snapshotId, attempted.id, randomUUID()), false)

  await page.goto(project + "/people")
  const colleague = { email: "schedule-run-reader@example.test", name: "Schedule run reader", role: "reader", password }
  await registerColleague(page, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  assert.equal((await reader.request.get(report)).status(), 404)
  const runProgress = new URL(report)
  runProgress.pathname += "/progress"
  runProgress.searchParams.set("run", `${attempted.id}:running`)
  assert.equal((await reader.request.get(runProgress.href)).status(), 404)
  const grant = (await listProjectAccess(pool, base)).find(item => item.email === colleague.email)
  assert(grant)
  const readerScope = { ...agreement, actorId: grant.id }
  assert.deepEqual(await listIntegrityRuns(pool, readerScope, agreement.snapshotId), [])
  assert.equal(await enqueueIntegrityRun(pool, readerScope, agreement.snapshotId, randomUUID(), 0, [newLink]), false)
  assert.equal(await retryIntegrityRun(pool, readerScope, agreement.snapshotId, partial.id, randomUUID()), false)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
