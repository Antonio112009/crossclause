// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { PoolClient } from "pg"
import { buildClauseOutline } from "../lib/clause-hierarchy.ts"
import { initialOrder, readDraft, type ClauseId, type OrderedDraft } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import type { ChainPassage, ChainPin, MemoryFact } from "../lib/contract-tests.ts"
import type { AgreementRef } from "../lib/memory-dashboard.ts"
import type {
  ImpactAgreement, ImpactAnchor, ImpactFact, ImpactFailure, ImpactPassage, ImpactRequest, ImpactScan,
} from "../lib/memory-impact.ts"
import { nodeKey } from "../lib/project-link-map.ts"
import { readTestChain, type ChainCache } from "./contract-test-chain.ts"
import type { OrganisationScope } from "./organisations.ts"
import { readMemory } from "./party-memory.ts"

type Versions = { current: MemoryFact; previous?: MemoryFact }
type Document = AgreementRef & { revision: number; created: string; draft: OrderedDraft }
export type ImpactContext = Versions & {
  status: "ready"; passages: ImpactPassage[]; documents: Document[]; digest: string
}

// Establish the same transaction-local profile as the editor. Never reconstruct
// the previous version from an older test or an unrelated statement.
async function versions(client: PoolClient, scope: OrganisationScope, target: ImpactFact, lock: boolean):
  Promise<Versions | ImpactFailure> {
  const data = await readMemory(client, { ...scope, projectId: target.projectId, contractId: target.contractId }, lock)
  if (!data) return { status: "denied" } as const
  const current = data.facts.find(entry => entry.id === target.fact.id.toLowerCase() && entry.version === target.fact.version)
  if (!current) return { status: "memoryChanged" } as const
  if (current.version === 1) return { current }
  const { rows: [old] } = await client.query<Omit<MemoryFact, "clientId">>(`
    SELECT fact_id AS id, version, to_json(updated_at) AS updated, kind, statement AS text, source
    FROM crossclause.party_memory_version
    WHERE (organisation_id, actor_id, fact_id, version) = ($1, $2, $3, $4)
  `, [scope.organisationId, scope.actorId, current.id, current.version - 1])
  return old ? { current, previous: { ...old, clientId: current.clientId } } : { current }
}

// Literal index matches plus a small bilingual vocabulary. The UI displays the
// actual matching terms as leads. Only a saved pointer is a test dependency.
const subjects = [
  ["insurance", "insured", "uninsured", "cover", "coverage", "страхование", "страхования", "страховка", "страховку",
    "страховки", "страхового", "страховой", "полис", "полиса"],
  ["payment", "payments", "invoice", "invoices", "fees", "оплаты", "оплата", "счета", "счетов", "счёта", "счётов", "платежей"],
  ["liability", "liabilities", "cap", "ответственность", "ответственности", "лимит", "лимита"],
  ["deletion", "delete", "deletes", "deleted", "erase", "erasure", "удаление", "удаления", "удалить"],
]
const common = new Set([
  "about", "after", "agreement", "also", "been", "business", "client", "company", "contract", "customer", "days",
  "does", "each", "from", "have", "into", "must", "only", "other", "party", "shall", "should", "supplier", "than",
  "that", "their", "them", "they", "this", "under", "when", "which", "will", "with", "within", "without", "would",
  "была", "было", "будет", "быть", "дней", "договор", "договору", "если", "есть", "клиент", "клиента", "компания",
  "компании", "может", "наша", "нашей", "после", "теперь", "течение", "только", "этот", "этой", "чтобы",
])

function terms({ current, previous }: Versions) {
  const words = new Set([current.text, previous?.text ?? ""].flatMap(text => text.toLowerCase().match(/\p{L}+/gu) ?? []))
  const relevant = [...words].filter(word => word.length >= 4 && word.length <= 48 && !common.has(word))
  for (const group of subjects) if (group.some(word => words.has(word))) relevant.push(...group)
  return [...new Set(relevant)]
}

export { terms as impactTerms }

type Indexed = AgreementRef & {
  title: string; project: string; revision: number; order: ClauseId[] | null
  entries: { id: ClauseId; parent: ClauseId | null; title: string; terms: string[] }[]
  tests: { clause: ClauseId; title: string }[]
}

export async function scanImpact(client: PoolClient, scope: OrganisationScope, target: ImpactFact): Promise<ImpactScan | ImpactFailure> {
  const pair = await versions(client, scope, target, false)
  if ("status" in pair) return pair
  const { current } = pair
  // One snapshot for the latest headings, matches, tests and grants. Return no
  // clause bodies or other tests' facts to the local picker.
  const { rows } = await client.query<Indexed>(`
    SELECT c.project_id AS "projectId", c.contract_id AS "contractId", p.name AS project,
      c.title, c.head_revision AS revision, r.draft -> 'order' AS "order",
      (SELECT json_agg(json_build_object(
        'id', s.clause_id, 'parent', r.draft -> 'clauses' -> s.clause_id -> 'attrs' ->> 'parent',
        'title', s.title, 'terms', ARRAY(
          SELECT term FROM unnest(tsvector_to_array(s.title_fts || coalesce(s.body_fts, ''::tsvector))) term
          WHERE term = ANY($5::text[]) ORDER BY term
        ))) FROM crossclause.contract_clause_search s
        WHERE (s.organisation_id, s.project_id, s.contract_id, s.revision) =
              (c.organisation_id, c.project_id, c.contract_id, c.head_revision)) AS entries,
      (SELECT coalesce(json_agg(json_build_object('clause', t.definition->>'clause', 'title', t.definition->>'title')
          ORDER BY t.test_id), '[]')
       FROM crossclause.contract_test t
       WHERE (t.organisation_id, t.project_id, t.contract_id, t.actor_id) =
             (c.organisation_id, c.project_id, c.contract_id, $2)
         AND EXISTS (SELECT FROM jsonb_array_elements(t.definition->'facts') entry
                     WHERE entry #>> '{memory,id}' = $3::uuid::text)) AS tests
    FROM crossclause.contract c JOIN crossclause.project p USING (organisation_id, project_id)
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE c.organisation_id = $1 AND r.revision = c.head_revision
      AND p.archived_at IS NULL AND crossclause.can_edit_project($1, c.project_id)
      AND EXISTS (SELECT FROM crossclause.party_memory
        WHERE (organisation_id, actor_id, fact_id, version) = ($1, $2, $3, $4))
      AND ($6::uuid IS NULL OR EXISTS (SELECT FROM crossclause.project_client
        WHERE (organisation_id, project_id, client_id) = ($1, c.project_id, $6)))
    ORDER BY p.name, c.title, c.project_id, c.contract_id
  `, [scope.organisationId, scope.actorId, current.id, current.version, terms(pair), current.clientId])
  if (!rows.length) return { status: "denied" }
  const agreements: ImpactAgreement[] = []
  for (const { entries, order, tests, ...agreement } of rows) {
    const index = new Map(entries?.map(row => [row.id, row]))
    const ids = order ?? initialOrder
    const outline = buildClauseOutline(ids, id => index.get(id)?.parent)
    if (!outline || ids.some(id => !index.has(id))) return { status: "incomplete" }
    const { projectId, contractId, revision } = agreement
    const base = `/workspace/${scope.organisationId}/projects/${projectId}/contracts/${contractId}`
    const clauses = ids.map(clause => {
      const { title, terms } = index.get(clause)!
      return { projectId, contractId, revision, clause, number: String(outline.get(clause)!.number), title, terms,
        href: contractLink(base, { revision, clause }), tests: tests.filter(t => t.clause === clause).map(t => t.title) }
    })
    agreements.push({ ...agreement, clauses, missing: tests.filter(t => !outline.has(t.clause)).map(t => t.title) })
  }
  return { status: "scanned", ...pair, agreements }
}

const documentKey = ({ projectId, contractId }: AgreementRef) => projectId.toLowerCase() + "/" + contractId.toLowerCase()
const sourceKey = (item: ImpactAnchor) => nodeKey(documentKey(item), item.clause)

type Checked = AgreementRef & {
  revision: number; created: string; draft: string; policy: number; association: string | null; origin: string | null
}

// The separate walks may have observed different database snapshots. Check
// every head, generation, grant, profile and exact directory link together.
async function documents(client: PoolClient, scope: OrganisationScope, target: ImpactFact, current: MemoryFact,
  pins: ChainPin[], lock: boolean) {
  const projects = pins.map(pin => pin.projectId)
  if (lock && current.clientId) {
    for (const projectId of [...new Set(projects)].sort()) {
      await client.query(`
        SELECT pg_advisory_xact_lock_shared(hashtextextended('project-client-link:' || $1::uuid::text || ':' || $2::uuid::text, 0))
      `, [scope.organisationId, projectId])
    }
  }
  const { rows } = await client.query<Checked>(`
    SELECT c.project_id AS "projectId", c.contract_id AS "contractId", r.revision,
      extract(epoch FROM c.created_at)::text AS created, r.draft::text, ai.version AS policy,
      pc.association_id AS association, origin.association_id AS origin
    FROM unnest($2::uuid[], $3::uuid[], $4::integer[], $5::uuid[]) seen(project_id, contract_id, revision, request_id)
    JOIN crossclause.contract c USING (project_id, contract_id)
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id, revision, request_id)
    JOIN crossclause.project_ai_policy($1, c.project_id) ai ON true
    LEFT JOIN crossclause.project_client pc ON (pc.organisation_id, pc.project_id, pc.client_id) = ($1, c.project_id, $6)
    LEFT JOIN crossclause.project_client origin ON (origin.organisation_id, origin.project_id, origin.client_id) = ($1, $7, $6)
    WHERE c.organisation_id = $1 AND c.head_revision = seen.revision
      AND crossclause.can_edit_project($1, c.project_id)
      AND crossclause.can_discuss_contract($1, c.project_id, c.contract_id)
      AND ai.purposes @> ARRAY['review','drafting'] AND ai.fields @> ARRAY['question','document','deal']
      AND ($6::uuid IS NULL OR (pc.association_id IS NOT NULL AND origin.association_id IS NOT NULL))
      AND EXISTS (SELECT FROM crossclause.party_memory
        WHERE (organisation_id, actor_id, fact_id, version) = ($1, $8, $9, $10))
    ORDER BY c.project_id, c.contract_id
    ${lock ? "FOR SHARE OF c" : ""}
  `, [scope.organisationId, projects, pins.map(pin => pin.contractId), pins.map(pin => pin.revision),
    pins.map(pin => pin.requestId), current.clientId, target.projectId, scope.actorId, current.id, current.version])
  return rows
}

export async function resolveImpact(client: PoolClient, scope: OrganisationScope, request: ImpactRequest,
  lock: boolean): Promise<ImpactContext | ImpactFailure> {
  const pair = await versions(client, scope, request, lock)
  if ("status" in pair) return pair
  const roots = new Set(request.roots.map(sourceKey))
  if (!roots.size || roots.size > 8 || roots.size !== request.roots.length) return { status: "invalid" }
  const cache: ChainCache = new Map()
  const pins = new Map<string, ChainPin>()
  const clauses = new Map<string, ChainPassage>()
  for (const { projectId, contractId, clause, revision } of request.roots) {
    const result = await readTestChain(client, { ...scope, projectId, contractId }, clause, { revision, model: true, cache })
    if (result.status !== "ready") return result
    for (const pin of result.pins) {
      const key = documentKey(pin)
      const other = pins.get(key)
      if (other && (other.requestId !== pin.requestId || other.revision !== pin.revision)) return { status: "stale" }
      pins.set(key, pin)
    }
    for (const row of result.chain) clauses.set(row.key, row)
    if (clauses.size > 100) return { status: "size" }
  }
  const sources = [...pins.values()]
  const checked = await documents(client, scope, request, pair.current, sources, lock)
  if (checked.length !== sources.length) return { status: "denied" }
  const authorised: Document[] = []
  const anchors = new Map<string, ImpactAnchor>()
  for (const { projectId, contractId, revision, draft, created } of checked) {
    const saved = readDraft(draft)
    authorised.push({ projectId, contractId, revision, created, draft: saved })
    for (const clause of saved.order) {
      const anchor = { projectId, contractId, revision, clause }
      anchors.set(sourceKey(anchor), anchor)
    }
  }
  const aliases = new Map([...clauses.keys()].map((key, i) => [key, "C" + (i + 1)]))
  const passages: ImpactPassage[] = []
  for (const { key, contract, number, title, text, href, links } of clauses.values()) {
    const anchor = anchors.get(key)
    if (!anchor || links.some(row => !aliases.has(row.to))) return { status: "incomplete" }
    passages.push({ ...anchor, key: aliases.get(key)!, contract, number, title, text, href, root: roots.has(sourceKey(anchor)),
      links: links.map(({ to, type }) => ({ to: aliases.get(to)!, type })) })
  }
  if (!passages.some(row => row.text.trim())) return { status: "empty" }
  const digest = createHash("sha256").update(JSON.stringify([
    request.projectId, request.contractId, request.locale, [...roots], pair, sources, passages,
    checked.map(({ created, policy, association, origin }) => [created, policy, association, origin]),
  ])).digest("hex")
  return { status: "ready", ...pair, passages, documents: authorised, digest }
}
