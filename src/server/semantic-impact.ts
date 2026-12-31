// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { noteSelectionLimit } from "../lib/clause-notes.ts"
import { proposalReplacement } from "../lib/clause-proposals.ts"
import { isClauseId, readDraft, type ClauseId } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import { nodeKey, projectLinkMap, type ContractLinkRow, type SemanticLinkRow } from "../lib/project-link-map.ts"
import { contextualEdits, proposalKey, type ProposalRoot } from "../lib/proposal-impact.ts"
import type { SemanticEvidence, SemanticImpactResult, SemanticRequest } from "../lib/semantic-impact.ts"
import { exact } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { semanticReviewEnabled } from "./chat-enabled.ts"
import { runMeteredReview } from "./metered-review.ts"
import { modelConnection } from "./model-catalogue.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid, type OrganisationScope } from "./organisations.ts"
import { parseSemanticImpact, semanticImpactInstructions, semanticImpactPayload } from "./semantic-impact-evidence.ts"
import { offerSemanticLinks, type SemanticPin } from "./semantic-links.ts"

const uuid = (id: unknown) => typeof id === "string" && validUuid(id)
const address = ({ projectId, contractId }: Pick<ProposalRoot, "projectId" | "contractId">) =>
  projectId.toLowerCase() + "/" + contractId.toLowerCase()

function validRequest(request: SemanticRequest) {
  if (!exact(request, ["locale", "edits"]) || !["ru", "en-GB"].includes(request.locale) ||
      !Array.isArray(request.edits) || !request.edits.length || request.edits.length > 100) return false
  const revisions = new Map<string, number>()
  for (const edit of request.edits) {
    if (!exact(edit, ["location", "original", "replacement"]) || !proposalReplacement(edit.original) ||
        edit.original.length > noteSelectionLimit || !proposalReplacement(edit.replacement) ||
        edit.original === edit.replacement) return false
    const root = edit.location
    if (!exact(root, ["projectId", "contractId", "revision", "clause"]) ||
        !uuid(root.projectId) || !uuid(root.contractId) || !isClauseId(root.clause) || !validRevision(root.revision)) return false
    const id = address(root)
    if (revisions.has(id) && revisions.get(id) !== root.revision) return false
    revisions.set(id, root.revision)
  }
  return true
}

type Saved = SemanticPin & {
  title: string; draft: string; links: ContractLinkRow[]; semantic: SemanticLinkRow[]
}
type Context = SemanticEvidence & { digest: string; pins: SemanticPin[] }

// Deliberately narrower than the free upstream scan. Resolve both ends of
// recorded links only inside the authorised set of edited agreements.
async function resolve(client: PoolClient, scope: OrganisationScope, request: SemanticRequest,
  version: number, lock: boolean) {
  const roots = request.edits.map(e => e.location)
  const documents = [...new Map(roots.map(row => [address(row), row])).values()]
  const { rows } = await client.query<Saved>(`
    SELECT c.project_id AS "projectId", c.contract_id AS "contractId", c.title, r.revision,
      r.request_id AS "requestId", extract(epoch FROM c.created_at)::text AS created, r.draft::text,
      coalesce((SELECT json_agg(json_build_object(
        'id', l.link_id, 'source', l.project_id || '/' || l.contract_id,
        'target', l.target_project_id || '/' || l.target_contract_id,
        'clause', l.target_clause_id, 'relationship', l.relationship) ORDER BY l.link_id)
        FROM crossclause.contract_clause_link l
        JOIN crossclause.contract t ON (t.organisation_id, t.project_id, t.contract_id) =
          (l.organisation_id, l.target_project_id, l.target_contract_id)
        WHERE (l.organisation_id, l.project_id, l.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
          AND t.created_at <= l.confirmed_at AND t.contract_id = ANY($3::uuid[])), '[]') AS links,
      coalesce((SELECT json_agg(json_build_object(
        'id', l.id, 'source', l.project_id || '/' || l.contract_id, 'from', l.clause_id,
        'target', l.target_project_id || '/' || l.target_contract_id, 'clause', l.target_clause_id,
        'changed', l.changed) ORDER BY l.id)
        FROM crossclause.current_semantic_link l
        WHERE (l.organisation_id, l.project_id, l.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
          AND l.target_contract_id = ANY($3::uuid[])), '[]') AS semantic
    FROM unnest($2::uuid[], $3::uuid[], $4::integer[]) d(project_id, contract_id, revision)
    JOIN crossclause.contract c USING (project_id, contract_id)
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id, revision)
    JOIN crossclause.project_ai_policy($1, c.project_id) ai ON ai.version = $5
    WHERE c.organisation_id = $1 AND c.head_revision = d.revision
      AND crossclause.can_edit_project($1, c.project_id)
      AND crossclause.can_discuss_contract($1, c.project_id, c.contract_id)
      AND ai.purposes @> ARRAY['review'] AND ai.fields @> ARRAY['question','document']
    ORDER BY c.project_id, c.contract_id
    ${lock ? "FOR SHARE OF c" : ""}
  `, [scope.organisationId, documents.map(d => d.projectId), documents.map(d => d.contractId),
    documents.map(d => d.revision), version])
  if (rows.length !== documents.length) return "denied"

  const map = projectLinkMap(rows.map(row => ({
    id: address(row), title: row.title, draft: readDraft(row.draft),
    href: `/workspace/${scope.organisationId}/projects/${row.projectId}/contracts/${row.contractId}`,
  })), rows.flatMap(row => row.links), rows.flatMap(row => row.semantic))
  const edited = new Set(roots.map(root => nodeKey(address(root), root.clause)))
  const known = new Set(edited)
  const incoming = Map.groupBy(map.links, link => link.to)
  for (const key of known) for (const link of incoming.get(key) ?? []) known.add(link.from)
  // A direct citation in the changed clause itself is not a hidden connection either.
  for (const link of map.links) if (edited.has(link.from)) known.add(link.to)

  const passages: SemanticEvidence["passages"] = []
  for (const [index, contract] of map.contracts.entries()) {
    const { projectId, contractId, revision } = rows[index]
    for (const node of contract.nodes) {
      const clause = node.key.slice(contract.id.length + 1) as ClauseId
      passages.push({ projectId, contractId, revision, clause, contract: contract.title,
        number: node.number, title: node.title, text: node.text, href: contractLink(contract.href, { revision, clause }),
        key: "C" + (passages.length + 1), candidate: !!node.text && !known.has(node.key) })
    }
  }
  const byKey = new Map(passages.map(p => [proposalKey(p), p]))
  for (const [id, edits] of Map.groupBy(request.edits, e => proposalKey(e.location))) {
    const row = byKey.get(id)
    if (!row) return "stale"
    if (!contextualEdits(row.text, edits, true)) return "ambiguous"
  }
  if (!passages.some(p => p.candidate)) return "noCandidates"
  const changes = request.edits.map(({ location, original, replacement }, i) =>
    ({ id: "E" + (i + 1), key: byKey.get(proposalKey(location))!.key, original, replacement }))
  const pins = rows.map(({ projectId, contractId, revision, requestId, created }) =>
    ({ projectId, contractId, revision, requestId, created }))
  const digest = createHash("sha256").update(JSON.stringify([version, pins, passages, changes])).digest("hex")
  return { digest, passages, changes, pins }
}

export async function runSemanticImpact(pool: Pool, scope: OrganisationScope, secret: string,
  request: SemanticRequest, approval?: string): Promise<SemanticImpactResult> {
  if (!secret || !uuid(scope.actorId) || !uuid(scope.organisationId)) return { status: "denied" }
  if (!validRequest(request)) return { status: "invalid" }
  const { projectId, contractId, revision } = request.edits[0].location
  const contract = { ...scope, projectId, contractId }
  const grant = await readProjectAiPolicy(pool, contract)
  if (!grant || !semanticReviewEnabled(grant.policy)) return { status: "denied" }
  const route = modelFor("review", grant.policy.routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", grant.policy.routes) : "auto"
  let failure: SemanticImpactResult | undefined
  let paid: number | undefined
  const result = await runMeteredReview<Context>(pool, contract, secret, { revision, route, depth }, approval, {
    binding: ["semantic-impact-v1", request.locale, grant.version],
    sourceBinding: data => data.digest,
    enabled: semanticReviewEnabled, fields: ["question", "document"],
    instructions: semanticImpactInstructions(request.locale),
    batch: { settled: amount => { paid = amount } },
    prepare: async client => {
      const data = await resolve(client, scope, request, grant.version, false)
      if (typeof data === "string") { failure = { status: data }; return null }
      return { input: semanticImpactPayload(data), data }
    },
    current: async (client, lock, data) => {
      const live = await resolve(client, scope, request, grant.version, lock)
      return typeof live !== "string" && live.digest === data.digest
    },
  })
  if (result.status === "preview") {
    const { data: { passages }, ...quote } = result
    return { ...quote, clauses: passages.length, candidates: passages.filter(p => p.candidate).length }
  }
  if (result.status !== "completed") {
    if (result.status === "denied" && failure) return failure
    return paid === undefined ? { status: result.status } : { status: result.status, pence: paid }
  }
  const { text, data, model, pence } = result
  const findings = parseSemanticImpact(text, data)
  if (!findings) return { status: "invalidReview", pence }
  const cited = new Set([...data.changes.map(change => change.key), ...findings.map(finding => finding.target)])
  const suggestions = await offerSemanticLinks(pool, scope, secret, data, findings, result.version).catch(() => null)
  if (!suggestions) return { status: "withheld", pence }
  return { status: "analysed", findings: suggestions, pence, model, changes: data.changes,
    passages: data.passages.filter(p => cited.has(p.key)) }
}
