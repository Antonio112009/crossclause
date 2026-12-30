// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { MemoryFact, TestRef } from "../lib/contract-tests.ts"
import type { ExtractionRequest, ExtractionResponse } from "../lib/memory-extraction.ts"
import { exact, prose } from "./agent-suggestions.ts"
import { memoryExtractionEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { extractionInstructions, extractionPayload, parseSuggestions } from "./memory-proposals.ts"
import { memoryTargets } from "./memory-targets.ts"
import { runMeteredReview } from "./metered-review.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"
import { readMemory } from "./party-memory.ts"

type Selection = { association: string | null; facts: MemoryFact[] }

function validSelection(refs: TestRef[]) {
  if (!Array.isArray(refs) || refs.length > 200) return false
  const seen = new Set<string>()
  for (const ref of refs) {
    if (!exact(ref, ["id", "version"]) || typeof ref.id !== "string" || !validUuid(ref.id) ||
        !Number.isInteger(ref.version) || ref.version < 1 || ref.version > 2_147_483_647 ||
        seen.has(ref.id.toLowerCase())) return false
    seen.add(ref.id.toLowerCase())
  }
  return true
}

// Resolve the editor's selection afresh, preserving the alias order. Pin the
// link itself so removing and reattaching a client invalidates an old preview.
async function selection(client: PoolClient, scope: ContractScope, clientId: string | null, refs: TestRef[], lock: boolean) {
  const memory = await readMemory(client, scope, lock)
  if (!memory) return null
  let association: string | null = null
  if (clientId) {
    if (!memory.clients.some(item => item.id === clientId)) return null
    const { rows: [row] } = await client.query<{ association_id: string }>(`
      SELECT association_id FROM crossclause.project_client
      WHERE (organisation_id, project_id, client_id) = ($1, $2, $3)
    `, [scope.organisationId, scope.projectId, clientId])
    if (!row) return null
    association = row.association_id
  }
  const available = new Map(memory.facts.map(fact => [fact.id, fact]))
  const facts: MemoryFact[] = []
  for (const { id, version } of refs) {
    const fact = available.get(id.toLowerCase())
    if (!fact || fact.version !== version || (fact.clientId !== null && fact.clientId !== clientId)) return null
    facts.push(fact)
  }
  return { association, facts }
}

export async function extractMemory(pool: Pool, scope: ContractScope, secret: string,
  request: ExtractionRequest): Promise<ExtractionResponse> {
  const keys = ["revision", "locale", "route", "depth", "message", "clientId", "compare"]
  if (!exact(request, request?.approval === undefined ? keys : [...keys, "approval"]) ||
      (request.locale !== "en-GB" && request.locale !== "ru") || !validSelection(request.compare) ||
      (request.clientId !== null && (typeof request.clientId !== "string" || !validUuid(request.clientId)))) {
    return { status: "invalid" }
  }
  const message = prose(request.message, 6000)
  if (message === null) return { status: "invalid" }
  if (!message) return { status: "empty" }
  const clientId = request.clientId?.toLowerCase() ?? null
  const current = async (client: PoolClient, lock: boolean, prepared: Selection) => {
    const latest = await selection(client, scope, clientId, prepared.facts, lock)
    return latest?.association === prepared.association
  }
  let stale = false
  const result = await runMeteredReview<Selection>(pool, scope, secret, request, request.approval, {
    binding: ["memory-extraction-v1", request.locale, clientId ?? ""],
    sourceBinding: data => JSON.stringify([data.association, data.facts.map(fact => [fact.id, fact.version])]),
    fields: ["question", "deal"],
    enabled: memoryExtractionEnabled,
    instructions: extractionInstructions(request.locale),
    prepare: async client => {
      const data = await selection(client, scope, clientId, request.compare, true)
      stale = !data
      return data && { input: extractionPayload(message, !!clientId, data.facts), data }
    },
    current,
  })
  if (result.status === "denied" && stale) return { status: "stale" }
  if (result.status === "preview") {
    const { data, ...receipt } = result
    return receipt
  }
  if (result.status !== "completed") return result
  const { text, model, pence, data, created, version } = result
  const proposals = parseSuggestions(text, message, !!clientId, data.facts)
  if (!proposals) return { status: "invalidReview", model, pence }

  // Resolve links only locally after settlement. Hold shared memory and client
  // locks while collecting candidates, then check the generation and grant again.
  const targets = await withOrganisationRead(pool, scope, async client => {
    if (!await current(client, true, data)) return null
    const matches = await memoryTargets(client, scope, clientId, proposals)
    const { rowCount } = await client.query(`
      SELECT FROM crossclause.contract
      WHERE (organisation_id, project_id, contract_id, head_revision) = ($1, $2, $3, $4)
        AND extract(epoch FROM created_at)::text = $5 AND crossclause.can_edit_project($1, $2)
        AND EXISTS (SELECT FROM crossclause.project_ai_policy($1, $2) WHERE version = $6)
    `, [scope.organisationId, scope.projectId, scope.contractId, request.revision, created, version])
    return rowCount === 1 ? matches : null
  }).catch(() => null)
  if (!targets || targets.length !== proposals.length) return { status: "withheld" }
  return { status: "extracted", model, pence,
    suggestions: proposals.map((item, index) => ({ ...item, targets: targets[index] })) }
}
