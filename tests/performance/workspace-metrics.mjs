// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"

export function fixtureId(name) {
  const digest = createHash("md5").update("bench-" + name).digest("hex")
  return [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20), digest.slice(20)].join("-")
}

export function newMetric() {
  return { durations: [], errors: 0 }
}

export function summarise(metric, target) {
  const sorted = metric.durations.toSorted((a, b) => a - b)
  const percentile = percent => sorted.length
    ? Math.round(sorted[Math.ceil(sorted.length * percent) - 1] * 10) / 10 : null
  return { samples: sorted.length, errors: metric.errors, p50Ms: percentile(0.5), p95Ms: percentile(0.95), targetMs: target }
}
