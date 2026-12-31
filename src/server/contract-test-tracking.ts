// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { PoolClient } from "pg"
import type {
  ChainPin, HistoryCitation, MemoryData, TestAssessment, TestChain, TestComparison, TestDefinition,
  SavedTest, TestImpact, TestRef, TestResponse,
} from "../lib/contract-tests.ts"
import type { ContractScope } from "./contracts.ts"
import { readTestChain, testSourcesCurrent, type ChainCache } from "./contract-test-chain.ts"
import { appendTestRun, latestTestRuns, readRunPins } from "./contract-test-history.ts"
import { listContractTests, readContractTest } from "./contract-test-store.ts"
import { readMemory } from "./party-memory.ts"

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")

// The stamp protects the exact comparison the editor chose to record. Impact
// uses content instead, so saving an unrelated clause does not raise an alarm.
export const comparisonStamp = (test: TestRef, before: ChainPin[], after: ChainPin[]) =>
  digest([test.id, test.version, before, after])

export function chainFingerprint(chain: TestChain) {
  return digest(chain.map(({ key, title, wordingId, links }) =>
    [key, title, wordingId, links.map(link => [link.to, link.type]).sort()]).sort())
}

export function memoryMatches(definition: TestDefinition, data: MemoryData | null) {
  let clientId: string | undefined
  return definition.facts.every(fact => {
    const ref = fact.memory
    if (!ref) return true
    const entry = data?.facts.find(item => item.id === ref.id)
    if (!entry) return false
    if (entry.clientId) {
      if (clientId && entry.clientId !== clientId) return false
      clientId = entry.clientId
    }
    return entry.version === ref.version && fact.party === (entry.clientId ? "client" : "company") &&
      fact.kind === entry.kind && fact.text === entry.text && fact.source === entry.source
  })
}

export async function currentFacts(client: PoolClient, scope: ContractScope, definition: TestDefinition, lock: boolean) {
  return !definition.facts.some(fact => fact.memory) || memoryMatches(definition, await readMemory(client, scope, lock))
}

async function head(client: PoolClient, scope: ContractScope) {
  const { rows: [row] } = await client.query<{ revision: number }>(`
    SELECT head_revision AS revision FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND crossclause.can_edit_project($1,$2)
  `, [scope.organisationId, scope.projectId, scope.contractId])
  return row?.revision
}

export async function testImpact(client: PoolClient, scope: ContractScope, revision: number, snapshot?: SavedTest[]): Promise<TestResponse> {
  const current = await head(client, scope)
  if (!current) return { status: "denied" }
  if (revision !== current) return { status: "stale" }
  const saved = snapshot ?? await listContractTests(client, scope)
  if (!saved.length) return { status: "impact", tests: [] }
  const memory = saved.some(test => test.definition.facts.some(f => f.memory)) ? await readMemory(client, scope) : null
  const latest = await latestTestRuns(client, scope)
  const cache: ChainCache = new Map()
  const tests: TestImpact[] = []
  for (const test of saved) {
    const { id, version, definition } = test
    const impact: TestImpact = { id, version, reasons: [] }
    tests.push(impact)
    if (!memoryMatches(definition, memory)) impact.reasons.push("memory")
    const last = latest.get(id)
    if (last?.fingerprint === "") impact.reasons.push("unavailable")
    else if (last) {
      impact.checked = { revision: last.revision, date: last.date, ai: last.ai }
      if (last.version !== version) impact.reasons.push("inputs")
    }
    const stored = await readContractTest(client, scope, test)
    if (!stored) return { status: "stale" }
    const options = { revision, cache }
    const before = await readTestChain(client, scope, definition.clause, { ...options, pins: stored.pins })
    const after = await readTestChain(client, scope, definition.clause, options)
    if (before.status !== "ready" || after.status !== "ready" ||
        !await testSourcesCurrent(client, scope, test, before.pins, after.pins, false, after.chain)) {
      if (!impact.reasons.includes("unavailable")) impact.reasons.push("unavailable")
      continue
    }
    impact.stamp = comparisonStamp(test, before.pins, after.pins)
    const fingerprint = chainFingerprint(after.chain)
    if (fingerprint !== (last?.fingerprint || chainFingerprint(before.chain))) impact.reasons.push("wording")
    if (!last?.ai && last?.lastAi &&
        (last.lastAi.version !== version || last.lastAi.fingerprint !== fingerprint)) impact.reasons.push("ai")
  }
  if (await head(client, scope) !== revision) return { status: "stale" }
  return { status: "impact", tests }
}

type ReviewedChain = { definition: TestDefinition; comparison: TestComparison; before: ChainPin[]; after: ChainPin[] }

export async function recordResult(client: PoolClient, scope: ContractScope, test: TestRef, data: ReviewedChain,
  ai?: { assessment: TestAssessment; model: string; pence: number; version: number }) {
  const { before, after, definition, comparison } = data
  const citations: HistoryCitation[] = []
  if (ai) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [scope.organisationId])
    const { rowCount } = await client.query(`
      SELECT FROM crossclause.project_ai_policy($1, $2) WHERE version = $3
    `, [scope.organisationId, scope.projectId, ai.version])
    if (!rowCount || !await currentFacts(client, scope, definition, true) ||
        !await testSourcesCurrent(client, scope, test, before, after, true, comparison.after)) return false
    for (const finding of ai.assessment.findings) {
      for (const { side, key } of finding.evidence) {
        if (citations.some(item => item.side === side && item.key === key)) continue
        const passage = comparison[side].find(row => row.key === key)
        if (!passage) return false
        const { href, number, contract, revision } = passage
        citations.push({ side, key, href, number, contract, revision })
      }
    }
  }
  return appendTestRun(client, scope, test, {
    definition, before, after, chain: comparison.after, fingerprint: chainFingerprint(comparison.after),
    ...(ai && { evaluation: { model: ai.model, pence: ai.pence, assessment: ai.assessment, citations } }),
  })
}

export async function replayRun(client: PoolClient, scope: ContractScope, test: TestRef, id: string): Promise<TestResponse> {
  const revision = await head(client, scope)
  if (!revision) return { status: "denied" }
  const run = await readRunPins(client, scope, test, id)
  if (!run) return { status: "incomplete" }
  const before = await readTestChain(client, scope, run.definition.clause, { revision, pins: run.before })
  const after = await readTestChain(client, scope, run.definition.clause, { revision, pins: run.after })
  if (before.status !== "ready" || after.status !== "ready" || !await readRunPins(client, scope, test, id)) {
    return { status: "incomplete" }
  }
  return { status: "replayed", snapshot: { before: before.chain, after: after.chain, stamp: "" } }
}
