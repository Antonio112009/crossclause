// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { isClauseId } from "../lib/contract.ts"
import type { ChainPin, TestComparison, TestDefinition, TestOperation, TestRef, TestResponse } from "../lib/contract-tests.ts"
import { exact, prose } from "./agent-suggestions.ts"
import { semanticReviewEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { readTestChain, testSourcesCurrent } from "./contract-test-chain.ts"
import { parseTestAssessment, testInstructions, testPayload } from "./contract-test-evidence.ts"
import { clearTestHistory, listTestRuns } from "./contract-test-history.ts"
import { deleteContractTest, listContractTests, readContractTest, saveContractTest } from "./contract-test-store.ts"
import { comparisonStamp, currentFacts, recordResult, replayRun, testImpact } from "./contract-test-tracking.ts"
import { manageMemory } from "./party-memory.ts"
import { runMeteredReview, type ReviewBatchContext } from "./metered-review.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const revision = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2147483647
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)

function validRef(ref: unknown): ref is TestRef {
  return exact(ref, ["id", "version"]) && uuid(ref.id) && revision(ref.version)
}

function validDefinition(input: TestDefinition) {
  return exact(input, ["title", "clause", "role", "baseline", "facts", "expectation"]) &&
    isClauseId(input.clause) && revision(input.baseline) && (input.role === "supplier" || input.role === "client") &&
    !!prose(input.title, 100) && !!prose(input.expectation, 600) &&
    Array.isArray(input.facts) && input.facts.length >= 1 && input.facts.length <= 8 &&
    Array.from(input.facts).every(fact => exact(fact, ["party", "kind", "text", "source", ...(fact?.memory === undefined ? [] : ["memory"])]) &&
      (fact.memory === undefined || validRef(fact.memory)) &&
      (fact.party === "company" || fact.party === "client") && !!prose(fact.text, 400) && prose(fact.source, 200) !== null &&
      (fact.kind === "confirmed" || fact.kind === "unknown" || fact.kind === "hypothetical"))
}

type ComparisonOperation = Pick<Extract<TestOperation, { action: "review" | "compare" | "record" }>, "action" | "test" | "revision">
type Compared = { status: "ready"; definition: TestDefinition; comparison: TestComparison; before: ChainPin[]; after: ChainPin[] }

export async function compareContractTest(client: PoolClient, scope: ContractScope, request: ComparisonOperation, lock = false):
  Promise<Compared | { status: "stale" | "incomplete" | "size" | "denied" | "memoryChanged" }> {
  const stored = await readContractTest(client, scope, request.test, lock)
  if (!stored) return { status: "stale" }
  const { definition, pins } = stored
  if (request.action !== "compare" && !await currentFacts(client, scope, definition, lock)) return { status: "memoryChanged" }
  const options = { revision: request.revision, model: request.action === "review", lock }
  const before = await readTestChain(client, scope, definition.clause, { ...options, pins })
  if (before.status !== "ready") return before
  const after = await readTestChain(client, scope, definition.clause, options)
  if (after.status !== "ready") return after
  if (!await testSourcesCurrent(client, scope, request.test, before.pins, after.pins, options.model, after.chain)) {
    return { status: "denied" }
  }
  const comparison = { before: before.chain, after: after.chain, stamp: comparisonStamp(request.test, before.pins, after.pins) }
  return { status: "ready", definition, comparison, before: before.pins, after: after.pins }
}

export async function reviewContractTest(pool: Pool, scope: ContractScope, secret: string,
  request: Extract<TestOperation, { action: "review" }>, batch?: ReviewBatchContext) {
  const { test, locale, approval } = request
  const keys = ["action", "revision", "test", "locale", "route", "depth"]
  if (!exact(request, approval === undefined ? keys : [...keys, "approval"]) ||
      (locale !== "en-GB" && locale !== "ru")) return { status: "invalid" } as const

  let memoryChanged = false
  const result = await runMeteredReview<Compared>(pool, scope, secret, request, approval, {
    batch,
    binding: ["contract-test-history-v2", test.id, test.version, locale],
    sourceBinding: data => data.comparison.stamp,
    enabled: policy => semanticReviewEnabled(policy) && policy.fields.includes("deal"),
    fields: ["question", "document", "deal"],
    instructions: data => testInstructions(locale, data.definition.role),
    prepare: async client => {
      const data = await compareContractTest(client, scope, request)
      memoryChanged = data.status === "memoryChanged"
      if (data.status !== "ready") return data.status === "size" ? "size" : null
      if (![...data.comparison.before, ...data.comparison.after].some(item => item.text.trim())) return "empty"
      return { input: testPayload(data.definition, data.comparison), data }
    },
    current: async (client, lock, prepared) => {
      const latest = await compareContractTest(client, scope, request, lock)
      return latest.status === "ready" && latest.comparison.stamp === prepared.comparison.stamp &&
        testPayload(latest.definition, latest.comparison) === testPayload(prepared.definition, prepared.comparison)
    },
  })
  if (result.status === "denied" && memoryChanged) return { status: "memoryChanged" } as const
  if (result.status === "preview") {
    const { data, ...receipt } = result
    return { ...receipt, comparison: data.comparison }
  }
  if (result.status !== "completed") return result
  const { data, text, model, pence } = result
  const assessment = parseTestAssessment(text, data.definition, data.comparison)
  if (!assessment) return { status: "invalidReview" } as const
  const recorded = await withOrganisationWrite(pool, scope, client =>
    recordResult(client, scope, test, data, { assessment, model, pence, version: result.version }))
  if (!recorded) return { status: "withheld" } as const
  return { status: "reviewed", comparison: data.comparison, assessment, model, pence } as const
}

export async function runContractTest(pool: Pool, scope: ContractScope, secret: string, operation: TestOperation): Promise<TestResponse> {
  const { organisationId, projectId, contractId, actorId } = scope
  if (![organisationId, projectId, contractId, actorId].every(uuid)) return { status: "denied" }
  if (operation?.action === "memory" || operation?.action === "remember" || operation?.action === "forget") {
    return manageMemory(pool, scope, operation)
  }
  if (operation?.action === "impact" && exact(operation, ["action", "revision"]) && revision(operation.revision)) {
    return withOrganisationRead(pool, scope, client => testImpact(client, scope, operation.revision))
  }
  if (operation?.action === "list" && exact(operation, ["action"])) {
    return withOrganisationRead<TestResponse>(pool, scope, async client => {
      const allowed = await client.query(`
        SELECT FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
          AND crossclause.can_edit_project($1, $2)
      `, [organisationId, projectId, contractId])
      if (!allowed.rowCount) return { status: "denied" }
      return { status: "listed", tests: await listContractTests(client, scope) }
    })
  }
  if (operation?.action === "save") {
    const { test, definition } = operation
    const keys = ["action", "definition", "revision"]
    if (!exact(operation, test === undefined ? keys : [...keys, "test"]) || (test !== undefined && !validRef(test)) ||
        !revision(operation.revision) || !validDefinition(definition) || definition.baseline > operation.revision) return { status: "invalid" }
    return withOrganisationWrite<TestResponse>(pool, scope, async client => {
      const prior = test && await readContractTest(client, scope, test)
      if (test && !prior) return { status: "stale" }
      if (!await currentFacts(client, scope, definition, true)) return { status: "memoryChanged" }
      // Editing a fact must not reset the reference point to a newer linked schedule.
      const same = prior && prior.definition.clause === definition.clause && prior.definition.baseline === definition.baseline
      const pinned = await readTestChain(client, scope, definition.clause, {
        revision: operation.revision, lock: true, ...(same ? { pins: prior.pins } : { baseline: definition.baseline }),
      })
      if (pinned.status !== "ready") return pinned
      return saveContractTest(client, scope, definition, pinned.pins, test)
    })
  }
  if (!operation || typeof operation !== "object" || !("test" in operation) || !validRef(operation.test)) return { status: "invalid" }
  if (operation.action === "history" && exact(operation, ["action", "test"])) {
    return withOrganisationRead<TestResponse>(pool, scope, async client => {
      const runs = await listTestRuns(client, scope, operation.test)
      return runs ? { status: "history", runs } : { status: "stale" }
    })
  }
  if (operation.action === "clearHistory" && exact(operation, ["action", "test"])) {
    return withOrganisationWrite<TestResponse>(pool, scope, async client =>
      await clearTestHistory(client, scope, operation.test) ? { status: "history", runs: [] } : { status: "stale" })
  }
  if (operation.action === "replay" && exact(operation, ["action", "test", "id"]) && uuid(operation.id)) {
    return withOrganisationRead(pool, scope, client => replayRun(client, scope, operation.test, operation.id))
  }
  if (operation.action === "record" && exact(operation, ["action", "test", "revision", "stamp"]) &&
      revision(operation.revision) && typeof operation.stamp === "string" && /^[a-f0-9]{64}$/.test(operation.stamp)) {
    return withOrganisationWrite<TestResponse>(pool, scope, async client => {
      const result = await compareContractTest(client, scope, operation, true)
      if (result.status !== "ready") return result
      if (result.comparison.stamp !== operation.stamp) return { status: "stale" }
      return await recordResult(client, scope, operation.test, result) ? { status: "recorded" } : { status: "stale" }
    })
  }
  if (operation.action === "delete" && exact(operation, ["action", "test"])) {
    return withOrganisationWrite(pool, scope, client => deleteContractTest(client, scope, operation.test))
  }
  if (operation.action === "review") return reviewContractTest(pool, scope, secret, operation)
  if (operation.action === "compare" && exact(operation, ["action", "revision", "test"]) && revision(operation.revision)) {
    return withOrganisationRead<TestResponse>(pool, scope, async client => {
      const result = await compareContractTest(client, scope, operation)
      return result.status === "ready" ? { status: "compared", comparison: result.comparison } : result
    })
  }
  return { status: "invalid" }
}
