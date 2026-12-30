// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { MemoryFact } from "../lib/contract-tests.ts"
import type { MemoryConflict } from "../lib/memory-dashboard.ts"
import type { ContractScope } from "./contracts.ts"

// readMemory establishes the agreement context for both parent rows.
export async function readConflictLinks(client: PoolClient, scope: ContractScope): Promise<MemoryConflict[]> {
  const result = await client.query<MemoryConflict>(`
    SELECT left_id AS "left", right_id AS "right", 'reported' AS reason
    FROM crossclause.party_memory_conflict
    WHERE organisation_id = $1 AND actor_id = $2
      AND nullif(current_setting('crossclause.memory_project_id', true), '')::uuid = $3
      AND nullif(current_setting('crossclause.memory_contract_id', true), '')::uuid = $4
    ORDER BY left_id, right_id
  `, [scope.organisationId, scope.actorId, scope.projectId, scope.contractId])
  return result.rows
}

// Compare the complete wording. Preserve conditions, currency, units and
// punctuation so that a number in another context cannot form a pair.
function signals(text: string) {
  const words = text.normalize("NFC").toLowerCase().trim().replace(/\s+/gu, " ").replace(/[.!]$/u, "")
    .replace(/’/gu, "'").replace(/\bcan't\b/gu, "cannot").replace(/\bwon't\b/gu, "will not").replace(/n't\b/gu, " not")
  const negatives = words.match(/(?:^| )(?:not|no|cannot|не|нет)(?= |$)/gu)
  const positive = negatives?.length !== 1 ? words : words
    .replace(/\bdoes not have\b/u, "has")
    .replace(/\bdoes not ([a-z]+)\b/u, "$1s")
    .replace(/\bdo not /u, "")
    .replace(/\bcannot\b/u, "can")
    .replace(/(^| )(?:not|no|не) (?!only |только )/u, "$1")
    .replace(/(^| )нет (\p{L}+ов)ки(?= |$)/u, "$1есть $2ка")
    .replace(/(^| )нет (\p{L}+[ае]ни)я(?= |$)/u, "$1есть $2е")
    .replace(/(^| )нет /u, "$1есть ")
  const numbers = words.match(/\d+(?:[.,]\d+)*/gu)
  const quantity = numbers?.length === 1 && /\p{L}/u.test(words) && !/\p{L}\d|\d\p{L}/u.test(words)
    ? numbers[0] : undefined
  return { positive, negated: positive !== words, quantity, pattern: quantity && words.replace(quantity, "#") }
}

export function memoryConflicts(facts: MemoryFact[], links: MemoryConflict[]): MemoryConflict[] {
  const current = new Map(facts.map(fact => [fact.id, fact]))
  const results = new Map<string, MemoryConflict>()
  function add({ left, right, reason }: MemoryConflict) {
    if (left === right || !current.has(left) || current.get(left)?.clientId !== current.get(right)?.clientId) return
    const key = [left, right].sort().join("/")
    if (!results.has(key)) results.set(key, { left, right, reason })
  }
  for (const link of links) add(link)

  // At most 100 statements per profile. Exclude unknowns and hypotheses
  // from local inference. An explicitly retained comparison still stands.
  type Entry = ReturnType<typeof signals> & { id: string }
  const profiles = new Map<string | null, Entry[]>()
  for (const fact of current.values()) {
    if (fact.kind !== "confirmed" || fact.text.trim().endsWith("?")) continue
    const group = profiles.get(fact.clientId) ?? []
    const a = { id: fact.id, ...signals(fact.text) }
    for (const b of group) {
      if (a.positive === b.positive && a.negated !== b.negated) {
        add({ left: b.id, right: a.id, reason: "opposite" })
      } else if (a.pattern && a.pattern === b.pattern && a.quantity !== b.quantity) {
        add({ left: b.id, right: a.id, reason: "quantity" })
      }
    }
    group.push(a)
    profiles.set(fact.clientId, group)
  }
  return [...results.values()]
}
