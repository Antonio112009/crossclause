// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { disabledAiPolicy, parseAiPolicy } from "../../../src/lib/ai-policy.ts"

test("OPS-008 a grant names its projects, provider, uses and fields without implicit extra access", () => {
  const off = disabledAiPolicy()
  assert.equal(off.enabled, false)
  assert.deepEqual(parseAiPolicy(off), off)
  const project = randomUUID()
  const grant = {
    ...off, enabled: true, provider: "openai", purposes: ["chat"], fields: ["question"],
    projectIds: [project], maxBytes: 1, retentionDays: 0,
  }
  assert.deepEqual(parseAiPolicy(grant), grant)
  const full = {
    ...grant, purposes: ["chat", "review", "drafting", "translation"], fields: ["question", "clause", "document"],
    maxBytes: 1_048_576, retentionDays: 365,
  }
  assert.deepEqual(parseAiPolicy(full), full)
  for (const invalid of [
    { enabled: false }, { provider: "external" }, { endpoint: "https://unapproved.example.test" },
    { purposes: [] }, { purposes: ["chat", "mcp"] }, { purposes: ["chat", "chat"] },
    { fields: [] }, { fields: ["document"] }, { fields: ["question", "notes"] }, { fields: ["question", "question"] },
    { projectIds: [] }, { projectIds: ["any"] }, { projectIds: [project, project.toUpperCase()] },
    { maxBytes: 0 }, { maxBytes: 1_048_577 }, { maxBytes: 1.5 },
    { retentionDays: null }, { retentionDays: -1 }, { retentionDays: 366 }, { retentionDays: 0.5 },
  ]) {
    assert.equal(parseAiPolicy({ ...grant, ...invalid }), null, JSON.stringify(invalid))
  }
})
