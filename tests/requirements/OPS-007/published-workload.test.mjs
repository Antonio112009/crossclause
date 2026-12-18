// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

const repository = new URL("../../../", import.meta.url)
const workload = [
  "db/test/benchmark-workspace.sql",
  "tests/browser/compose-https-proxy.mjs",
  "tests/browser/first-session.mjs",
  "tests/performance/workspace-browser.mjs",
  "tests/performance/workspace-metrics.mjs",
]

test("OPS-007 a published full HTTPS run met the latency, persistence and review budgets", () => {
  const evidence = JSON.parse(readFileSync(new URL("https-full.json", import.meta.url), "utf8"))
  const requirement = readFileSync(new URL("spec.sha256", import.meta.url), "utf8").trim()
  assert.match(requirement, /^[0-9a-f]{64}$/)
  assert.equal(evidence.requirementSha256, requirement)

  const workloadHash = createHash("sha256")
  for (const path of workload) {
    workloadHash.update(path).update("\0").update(readFileSync(new URL(path, repository))).update("\0")
  }
  assert.equal(evidence.workloadSha256, workloadHash.digest("hex"), "The measured workload must match the current fixture")
  assert.match(evidence.commit, /^[0-9a-f]{40}$/)
  assert.match(evidence.tree, /^[0-9a-f]{40}$/)
  assert.match(evidence.webImage, /^sha256:[0-9a-f]{64}$/)
  assert.equal(new Date(evidence.completedAt).toISOString(), evidence.completedAt)
  assert.equal(evidence.cpus, 4)
  assert.equal(evidence.memoryBytes, 8_000_000_000)

  const run = evidence.run
  assert.equal(run.scope, "browser HTTPS workload")
  assert.equal(run.http, true)
  assert.equal(run.reviewQueue, true)
  assert.equal(run.timing, "Chromium request start to response end")
  assert.equal(run.clauses, 100_000)
  assert.equal(run.editors, 10)
  assert(Number.isFinite(run.warmupSeconds) && run.warmupSeconds >= 30)
  assert(Number.isFinite(run.measuredSeconds) && run.measuredSeconds >= 900)
  assert.equal(run.warmupErrors, 0)
  assert.equal(run.persistedDrafts, run.editors)

  for (const [operation, target] of Object.entries({ search: 1000, save: 500, queue: 2000 })) {
    const metric = run[operation]
    assert(Number.isSafeInteger(metric.samples) && metric.samples > 0, `${operation} has no samples`)
    assert.equal(metric.errors, 0)
    assert.equal(metric.targetMs, target)
    assert(Number.isFinite(metric.p50Ms) && Number.isFinite(metric.p95Ms))
    assert(0 <= metric.p50Ms && metric.p50Ms <= metric.p95Ms && metric.p95Ms <= target, `${operation} exceeded its p95 budget`)
  }

  const { expected, completed, pending } = run.reviewOutcomes
  assert(Number.isSafeInteger(expected) && expected >= run.queue.samples)
  assert.equal(completed, expected)
  assert.equal(pending, 0)
})
