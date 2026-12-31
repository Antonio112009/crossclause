// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { PoolClient } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { excerpt, isClauseId, readDraft, targetTitle, type ClauseId } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import { storedReferences } from "../lib/contract-references.ts"
import type { ChainPassage, ChainPin, TestChain, TestRef } from "../lib/contract-tests.ts"
import { linkMap } from "../lib/link-map.ts"
import { nodeKey } from "../lib/project-link-map.ts"
import { draftTextVariables } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid } from "./organisations.ts"

type ChainOptions = { revision: number; baseline?: number; pins?: ChainPin[]; model?: boolean; lock?: boolean; cache?: ChainCache }
type ChainResult = { status: "ready"; chain: TestChain; pins: ChainPin[] }
  | { status: "incomplete" | "size" | "stale" | "denied" }
type Address = Pick<ChainPin, "projectId" | "contractId">
type Destination = Address & { clause: ClauseId }
type Citation = Destination & { id: string; relationship: string; available: boolean }
type Dependency = Destination & { id: string; source: ClauseId }
const documentKey = ({ projectId, contractId }: Address) => projectId + "/" + contractId
const maxPassages = 100
// Keep even a 100-document set of pins within the history ledger's 32 KiB.
const maxDependencies = 200

function validPin(pin: ChainPin) {
  const { projectId, contractId, requestId, revision, semantic } = pin
  return validRevision(revision) && [projectId, contractId, requestId].every(validUuid) &&
    (semantic === undefined || (Array.isArray(semantic) && semantic.length > 0 &&
      semantic.length <= maxDependencies && semantic.every(validUuid)))
}

// An explicit historical revision sets the cut-off for every linked agreement.
// Keep the database's timestamp precision, including saves in the same millisecond.
async function readDocument(client: PoolClient, organisationId: string, address: Address,
  revision: number | undefined, cutoff: string | undefined, lock: boolean, pin?: ChainPin) {
  const { projectId, contractId } = address
  const { rows: [row] } = await client.query<{
    head: number; title: string; revision: number; requestId: string; saved: string; draft: string
  }>(`
    SELECT c.head_revision AS head, c.title, r.revision, r.request_id AS "requestId", r.created_at::text AS saved, r.draft::text
    FROM crossclause.contract c
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1, $2, $3)
      AND crossclause.can_edit_project($1, $2)
      AND r.revision <= c.head_revision
      AND r.revision = coalesce($4::integer, CASE WHEN $5::timestamptz IS NULL THEN c.head_revision ELSE (
        SELECT max(p.revision) FROM crossclause.contract_revision p
        WHERE (p.organisation_id, p.project_id, p.contract_id) = ($1, $2, $3)
          AND p.revision <= c.head_revision AND p.created_at <= $5
      ) END)
    ${lock ? "FOR SHARE OF c" : ""}
  `, [organisationId, projectId, contractId, revision ?? null, cutoff ?? null])
  if (!row) return
  const draft = readDraft(row.draft)
  const variables = [...draftTextVariables(draft).keys()]
  // Keep the source's link even after revocation. A missing destination or a
  // contract created after link confirmation cannot stand in for the original.
  const references = !variables.length ? [] : (await client.query<Citation>(`
    SELECT link_id AS id, target_project_id AS "projectId", target_contract_id AS "contractId",
      target_clause_id AS clause, relationship, target.contract_id IS NOT NULL AS available
    FROM crossclause.contract_clause_link link
    LEFT JOIN crossclause.contract target ON (target.organisation_id, target.project_id, target.contract_id)
      = (link.organisation_id, link.target_project_id, link.target_contract_id) AND target.created_at <= link.confirmed_at
    WHERE (link.organisation_id, link.project_id, link.contract_id) = ($1, $2, $3) AND link_id = ANY($4::uuid[])
  `, [organisationId, projectId, contractId, variables])).rows
  // Confirmations live outside the draft. A saved comparison must retain its
  // exact edges even when a later confirmation uses the same clause pair.
  const at = cutoff ?? (row.revision < row.head ? row.saved : null)
  const semantic = pin && !pin.semantic ? [] : (await client.query<Dependency>(`
    SELECT id, clause_id AS source, target_project_id AS "projectId",
      target_contract_id AS "contractId", target_clause_id AS clause
    FROM crossclause.semantic_link
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      AND decision = 'confirmed' AND revision <= $4
      AND CASE WHEN $5::uuid[] IS NOT NULL THEN id = ANY($5)
               WHEN $6::timestamptz IS NULL THEN removed_at IS NULL
               ELSE created_at <= $6 AND (removed_at IS NULL OR removed_at > $6) END
    ORDER BY id
  `, [organisationId, projectId, contractId, row.revision, pin?.semantic ?? null, at])).rows
  const { links, unresolved } = linkMap(draft)
  return {
    title: row.title, saved: row.saved, head: row.head, draft, outline: clauseOutline(draft),
    // Keep authored numbers and custom wording. Only automatic labels get a stable target.
    stableNumbers: new Map(draft.order.map(id => [id, { number: id }])),
    pin: { projectId, contractId, revision: row.revision, requestId: row.requestId },
    semantic: Map.groupBy(semantic, link => link.source),
    outgoing: Map.groupBy(links, link => link.from), broken: new Set(unresolved.map(link => link.from)),
    references: new Map(references.map(link => [link.id, link])), ids: new Set(references.map(link => link.id)),
  }
}

type Document = NonNullable<Awaited<ReturnType<typeof readDocument>>>
// A single read-only impact scan can share a parse of an agreement across tests.
// Never reuse across transactions. Every walk still rechecks its grants and heads.
export type ChainCache = Map<string, Document>

// The walk can span several READ COMMITTED statements. Check every generation,
// head and grant together before any passages can leave the transaction.
async function stillVisible(client: PoolClient, scope: ContractScope, pins: ChainPin[], heads: (number | null)[],
  model: boolean, saved?: { test: TestRef; before: ChainPin[] }, live?: { chain: TestChain; pins: ChainPin[] }) {
  const { organisationId, projectId, contractId, actorId } = scope
  const { rowCount } = await client.query(`
    SELECT FROM unnest($2::uuid[], $3::uuid[], $4::integer[], $5::integer[], $6::uuid[])
      AS seen(project_id, contract_id, head, revision, request_id)
    JOIN crossclause.contract c USING (project_id, contract_id)
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id, revision, request_id)
    WHERE c.organisation_id = $1 AND c.head_revision >= seen.revision
      AND (seen.head IS NULL OR c.head_revision = seen.head)
      AND crossclause.can_edit_project($1, c.project_id)
      AND (NOT $7::boolean OR EXISTS (
        SELECT FROM crossclause.project_ai_policy($1, c.project_id)
        WHERE 'review' = ANY(purposes) AND ARRAY['question','document','deal'] <@ fields
      ))
      AND ($8::uuid IS NULL OR EXISTS (
        SELECT FROM crossclause.contract_test
        WHERE (organisation_id, project_id, contract_id, actor_id, test_id, version) = ($1, $9, $10, $11, $8, $12)
          AND pins = $13::jsonb
      ))
      AND ($14::text[] IS NULL OR ARRAY(
        SELECT id FROM crossclause.semantic_link
        WHERE organisation_id = $1 AND decision = 'confirmed' AND removed_at IS NULL
          AND project_id = ANY($2) AND contract_id = ANY($3)
          AND project_id || '/' || contract_id || ':' || clause_id = ANY($14)
        ORDER BY id
      ) = $15::uuid[])
  `, [organisationId, pins.map(pin => pin.projectId), pins.map(pin => pin.contractId),
    heads, pins.map(pin => pin.revision), pins.map(pin => pin.requestId), model,
    saved?.test.id ?? null, projectId, contractId, actorId, saved?.test.version ?? null, saved ? JSON.stringify(saved.before) : null,
    live?.chain.map(p => p.key) ?? null, live?.pins.flatMap(p => p.semantic ?? []).sort() ?? []])
  return rowCount === pins.length
}

// A branch can be present on only one side. Revalidate the union, including
// superseded references, in the same snapshot as the private fact set.
export async function testSourcesCurrent(client: PoolClient, scope: ContractScope, test: TestRef,
  before: ChainPin[], after: ChainPin[], model: boolean, chain: TestChain): Promise<boolean> {
  const root = documentKey(scope).toLowerCase()
  if (!before.length || !after.length || documentKey(before[0]) !== root || documentKey(after[0]) !== root) return false
  return stillVisible(client, scope, [...before, ...after], [...before.map(() => null), ...after.map(pin => pin.revision)],
    model, { test, before }, { pins: after, chain })
}

export async function readTestChain(client: PoolClient, scope: ContractScope, clause: ClauseId,
  { revision, baseline, pins, model = false, lock = false, cache }: ChainOptions): Promise<ChainResult> {
  if (!validRevision(revision) || !isClauseId(clause) || (baseline !== undefined &&
      (!validRevision(baseline) || baseline > revision || pins))) return { status: "incomplete" }
  if (pins && (!pins.length || pins.length > maxPassages || !pins.every(validPin))) return { status: "incomplete" }
  const pinned = pins && new Map(pins.map(pin => [documentKey(pin), pin]))
  const root = { projectId: scope.projectId.toLowerCase(), contractId: scope.contractId.toLowerCase(), clause }
  const queue = new Map<string, Destination>([[nodeKey(documentKey(root), clause), root]])
  const documents = new Map<string, Document>()
  const traversed = new Map<string, string[]>()
  let dependencyCount = 0
  const chain: TestChain = []
  let cutoff: string | undefined
  let length = 0
  for (const [key, source] of queue) {
    const id = documentKey(source)
    let doc = documents.get(id)
    if (!doc) {
      const pin = pinned?.get(id)
      if (pinned && !pin) return { status: "incomplete" }
      const selected = pin?.revision ?? (source === root ? baseline : undefined)
      const cacheKey = JSON.stringify([id, selected, cutoff, pin ? pin.semantic ?? [] : null])
      doc = (!lock && cache?.get(cacheKey)) || await readDocument(client, scope.organisationId, source, selected, cutoff, lock, pin)
      if (!doc) return { status: source === root && !selected ? "denied" : "incomplete" }
      if (!lock && cache && cache.size < 100) cache.set(cacheKey, doc)
      if (pin && doc.pin.requestId !== pin.requestId) return { status: "incomplete" }
      if (source === root) {
        if (doc.head !== revision) return { status: "stale" }
        if (baseline && baseline < revision) cutoff = doc.saved
      }
      documents.set(id, doc)
    }
    const from = source.clause
    const placement = doc.outline.get(from)
    if (!placement || doc.broken.has(from)) return { status: "incomplete" }
    const body = doc.draft.clauses[from]
    const text = excerpt(body, doc.outline)
    length += text.length
    if (length > 100_000) return { status: "size" }
    const edges = new Map<string, ChainPassage["links"][number]>()
    function connect(target: Destination, type: string) {
      const to = nodeKey(documentKey(target), target.clause)
      if (!queue.has(to)) queue.set(to, target)
      edges.set(to + "/" + type, { to, type })
    }
    for (const link of doc.outgoing.get(from) ?? []) {
      for (const type of link.types) connect({ ...source, clause: link.to }, type)
    }
    for (const reference of storedReferences(body, doc.ids).keys()) {
      const target = doc.references.get(reference)!
      if (!target.available) return { status: "incomplete" }
      connect(target, target.relationship)
    }
    for (const link of doc.semantic.get(from) ?? []) {
      if (++dependencyCount > maxDependencies) return { status: "size" }
      const ids = traversed.get(id) ?? []
      ids.push(link.id)
      traversed.set(id, ids)
      connect(link, "semantic")
    }
    if (queue.size > maxPassages) return { status: "size" }
    const href = `/workspace/${scope.organisationId}/projects/${source.projectId}/contracts/${source.contractId}`
    chain.push({
      key, contract: doc.title, revision: doc.pin.revision, number: String(placement.number),
      wordingId: createHash("sha256").update(excerpt(body, doc.stableNumbers)).digest("hex"),
      title: targetTitle(from, doc.draft.clauses), text, links: [...edges.values()],
      href: contractLink(href, { revision: doc.pin.revision, clause: from }),
    })
  }
  if (pins && pins.length !== documents.size) return { status: "incomplete" }
  const loaded = [...documents.values()]
  const sources = loaded.map(({ pin }) => {
    const semantic = traversed.get(documentKey(pin))
    return semantic ? { ...pin, semantic: semantic.sort() } : pin
  })
  if (pinned && sources.some(pin => JSON.stringify(traversed.get(documentKey(pin))) !==
    JSON.stringify(pinned.get(documentKey(pin))?.semantic))) return { status: "incomplete" }
  const live = pins || cutoff ? undefined : { pins: sources, chain }
  if (!await stillVisible(client, scope, sources, loaded.map(doc => doc.head), model, undefined, live)) return { status: "denied" }
  return { status: "ready", chain, pins: sources }
}
