// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

test("OPS-007 the short workload keeps saves and fixed review results while searching", async () => {
  const { stdout } = await run("bash", ["scripts/test-postgres.sh", "--benchmark"], {
    timeout: 100_000,
    maxBuffer: 1024 * 1024,
    env: { ...process.env, CROSSCLAUSE_BENCHMARK_SECONDS: "4", CROSSCLAUSE_BENCHMARK_WARMUP: "1",
      CROSSCLAUSE_BENCHMARK_CONTRACTS: "10", CROSSCLAUSE_BENCHMARK_REVIEW: "1" },
  })
  const reportStart = stdout.lastIndexOf("\n{")
  assert(reportStart >= 0, "The benchmark must emit its JSON report")
  const report = JSON.parse(stdout.slice(reportStart + 1))
  assert.equal(report.scope, "smoke run")
  assert.equal(report.http, false)
  assert.equal(report.clauses, 1000)
  assert.equal(report.editors, 10)
  assert.equal(report.persistedDrafts, 10)
  for (const metric of [report.search, report.save, report.queue]) {
    assert(metric.samples > 0 && Number.isFinite(metric.p50Ms) && Number.isFinite(metric.p95Ms))
    assert.equal(metric.errors, 0)
  }
  assert(report.reviewOutcomes.expected > 0)
  assert.equal(report.reviewOutcomes.completed, report.reviewOutcomes.expected)
  assert.equal(report.reviewOutcomes.pending, 0)
  assert.equal(report.reviewOutcomes.workerErrors, 0)
})
