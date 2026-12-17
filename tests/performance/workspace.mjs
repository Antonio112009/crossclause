// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { Pool } from "pg"
import { readContract, saveContract } from "../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../src/server/contract-snapshots.ts"
import { enqueueIntegrityRun, integrityCheck, processIntegrityRun } from "../../src/server/integrity-runs.ts"
import { withOrganisationRead } from "../../src/server/organisations.ts"
import { searchWorkspace } from "../../src/server/workspace-search.ts"

const duration = Number(process.env.CROSSCLAUSE_BENCHMARK_SECONDS)
const warmup = Number(process.env.CROSSCLAUSE_BENCHMARK_WARMUP)
const contracts = Number(process.env.CROSSCLAUSE_BENCHMARK_CONTRACTS)
const editors = 10
const targets = { search: 1000, save: 500, queue: 2000 }
const reviewQueue = process.env.CROSSCLAUSE_BENCHMARK_REVIEW === "1"

function fixtureId(name) {
  const digest = createHash("md5").update("bench-" + name).digest("hex")
  return [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20), digest.slice(20)].join("-")
}

function newMetric() {
  return { durations: [], errors: 0 }
}

function summarise(metric, target) {
  const sorted = metric.durations.toSorted((a, b) => a - b)
  const percentile = percent => sorted.length
    ? Math.round(sorted[Math.ceil(sorted.length * percent) - 1] * 10) / 10 : null
  return { samples: sorted.length, errors: metric.errors, p50Ms: percentile(0.5), p95Ms: percentile(0.95), targetMs: target }
}

const pool = new Pool({ max: editors, statement_timeout: 30_000 })
const reviewPool = reviewQueue ? new Pool({ max: 2, statement_timeout: 30_000 }) : null
let stopReview = false
let workerErrors = 0

async function runReviewWorker(workerPool) {
  while (!stopReview) {
    try {
      if (await processIntegrityRun(workerPool)) continue
    } catch {
      workerErrors++
    }
    await wait(100)
  }
}

const processor = reviewPool && runReviewWorker(reviewPool)
try {
  const workers = await Promise.all(Array.from({ length: editors }, async (_, index) => {
    const number = index + 1
    const scope = {
      actorId: fixtureId("actor-" + number), organisationId: fixtureId("organisation"),
      projectId: fixtureId("project-" + number), contractId: fixtureId("contract-" + number),
    }
    const contract = await readContract(pool, scope)
    if (!contract?.canEdit || contract.draft.order.length !== 100) throw Error("Invalid benchmark fixture")
    const snapshot = reviewQueue ? await nameContractSnapshot(pool, scope, {
      id: randomUUID(), revision: contract.revision, name: "Synthetic fixed review",
    }) : null
    if (reviewQueue && !snapshot) throw Error("Could not name the fixed benchmark snapshot")
    return { scope, snapshot, draft: contract.draft, revision: contract.revision, saves: 0, queued: 0, lastText: "" }
  }))

  async function measure(metric, operation) {
    const start = performance.now()
    try {
      await operation()
      metric.durations.push(performance.now() - start)
    } catch {
      metric.errors++
    }
  }

  async function phase(seconds) {
    const metrics = { search: newMetric(), save: newMetric(), queue: newMetric() }
    const until = performance.now() + seconds * 1000
    await Promise.all(workers.map(async (worker, index) => {
      let iteration = 0
      while (performance.now() < until) {
        const workspaceWide = iteration++ % 2 === 0
        await measure(metrics.search, async () => {
          const hits = await searchWorkspace(pool, worker.scope, workspaceWide ? null : worker.scope.projectId, {
            text: workspaceWide ? "sycamore schedule" : "handover date", phrase: true,
          })
          if (!hits.some(hit => hit.kind === "clause" && (workspaceWide || hit.projectId === worker.scope.projectId))) {
            throw Error("The expected synthetic clause did not appear")
          }
        })
        await measure(metrics.save, async () => {
          const text = "Fictional editor " + (index + 1) + " save " + (worker.saves + 1)
          const first = worker.draft.clauses[worker.draft.order[0]].content[0]
          first.content = [{ type: "text", text }]
          const result = await saveContract(pool, worker.scope, {
            base: worker.revision, requestId: randomUUID(), draft: worker.draft,
          })
          if (result.status !== "saved" || result.revision !== worker.revision + 1) throw Error("Unconfirmed benchmark save")
          worker.revision = result.revision
          worker.saves++
          worker.lastText = text
        })
        if (worker.snapshot && iteration % 10 === 1) {
          await measure(metrics.queue, async () => {
            const queued = await enqueueIntegrityRun(pool, worker.scope, worker.snapshot.id, randomUUID(),
              integrityCheck.clauses | integrityCheck.starter)
            if (!queued) throw Error("Unconfirmed benchmark enqueue")
            worker.queued++
          })
        }
      }
    }))
    return metrics
  }

  async function reviewOutcomes() {
    const expected = workers.reduce((total, worker) => total + worker.queued, 0)
    const until = performance.now() + 20_000
    let completed = 0
    let pending = 0
    do {
      const counts = await Promise.all(workers.map(worker => withOrganisationRead(pool, worker.scope, async client => {
        const { rows } = await client.query(`
          SELECT count(*) FILTER (WHERE status = 'completed' AND revision = $5
            AND result->>'checkedClauses' = '100')::integer AS completed,
            count(*) FILTER (WHERE status IN ('queued', 'running'))::integer AS pending
          FROM crossclause.integrity_run
          WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
        `, [worker.scope.organisationId, worker.scope.projectId, worker.scope.contractId, worker.snapshot.id, worker.snapshot.revision])
        return rows[0]
      })))
      completed = counts.reduce((total, count) => total + count.completed, 0)
      pending = counts.reduce((total, count) => total + count.pending, 0)
      if (!pending) break
      await wait(100)
    } while (performance.now() < until)
    return { expected, completed, pending, workerErrors }
  }

  await phase(warmup)
  const start = performance.now()
  const metrics = await phase(duration)
  const elapsedSeconds = Math.round((performance.now() - start) / 100) / 10
  const persisted = await Promise.all(workers.map(async worker => {
    const latest = await readContract(pool, worker.scope)
    const first = latest?.draft.clauses[latest.draft.order[0]].content[0]
    return latest?.revision === worker.revision && first?.content[0].text === worker.lastText && worker.saves > 0
  }))
  const outcomes = reviewQueue ? await reviewOutcomes() : null
  const report = {
    scope: duration === 900 && contracts === 1000 && warmup >= 30
      ? reviewQueue ? "adapter with concurrent review" : "adapter baseline" : "smoke run",
    http: false, reviewQueue, clauses: contracts * 100, editors, warmupSeconds: warmup,
    measuredSeconds: elapsedSeconds, search: summarise(metrics.search, targets.search), save: summarise(metrics.save, targets.save),
    ...(outcomes ? { queue: summarise(metrics.queue, targets.queue), reviewOutcomes: outcomes } : {}),
    persistedDrafts: persisted.filter(Boolean).length,
  }
  console.log(JSON.stringify(report, null, 2))
  if (report.persistedDrafts !== editors || !report.search.samples || !report.save.samples ||
    report.search.errors || report.save.errors) process.exitCode = 1
  if (outcomes && (!report.queue.samples || report.queue.errors || outcomes.completed !== outcomes.expected ||
    outcomes.pending || outcomes.workerErrors)) process.exitCode = 1
} finally {
  stopReview = true
  await processor
  await Promise.all([pool.end(), reviewPool?.end()])
}
