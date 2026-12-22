// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

async function runSmoke(script, { seconds, warmup }) {
  const { stdout } = await run("bash", [script, "--benchmark"], {
    timeout: 150_000,
    maxBuffer: 1024 * 1024,
    env: { ...process.env, CROSSCLAUSE_BENCHMARK_SECONDS: String(seconds), CROSSCLAUSE_BENCHMARK_WARMUP: String(warmup),
      CROSSCLAUSE_BENCHMARK_CONTRACTS: "10", CROSSCLAUSE_BENCHMARK_REVIEW: "1" },
  })
  const reportStart = stdout.lastIndexOf("\n{") + 1
  assert.equal(stdout[reportStart], "{", "The benchmark must emit its JSON report")
  const report = JSON.parse(stdout.slice(reportStart))
  assert.equal(report.reviewQueue, true)
  assert.equal(report.clauses, 1000)
  assert.equal(report.editors, 10)
  assert.equal(report.warmupSeconds, warmup)
  assert(report.measuredSeconds >= seconds)
  assert.equal(report.persistedDrafts, 10)
  for (const metric of [report.search, report.save, report.queue]) {
    assert(metric.samples > 0 && Number.isFinite(metric.p50Ms) && Number.isFinite(metric.p95Ms))
    assert(metric.p50Ms >= 0 && metric.p95Ms >= metric.p50Ms)
    assert.equal(metric.errors, 0)
  }
  assert(report.reviewOutcomes.expected > 0)
  assert.equal(report.reviewOutcomes.completed, report.reviewOutcomes.expected)
  assert.equal(report.reviewOutcomes.pending, 0)
  return report
}

test("OPS-007 the short adapter workload keeps saves and fixed review results while searching", async () => {
  const report = await runSmoke("scripts/test-postgres.sh", { seconds: 4, warmup: 1 })
  assert.equal(report.scope, "smoke run")
  assert.equal(report.http, false)
  assert.equal(report.reviewOutcomes.workerErrors, 0)
})

test("OPS-007 the short HTTPS workload measures real browser requests and preserves acknowledged edits", async () => {
  const report = await runSmoke("scripts/test-compose.sh", { seconds: 5, warmup: 2 })
  assert.equal(report.scope, "HTTPS smoke run")
  assert.equal(report.http, true)
  assert.equal(report.timing, "Chromium request start to response end")
  assert.equal(report.warmupErrors, 0)
})
