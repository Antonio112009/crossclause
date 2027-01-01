// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { PendingRepair, PlaybookCheck, PlaybookRecord, RecordTarget } from "../lib/playbook-dashboard.ts"
import type { PlaybookRef } from "../lib/playbook-intelligence.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type Basis = {
  playbook: PlaybookRef
  association?: string
  revision: number
  created: string
  version: number
}
type Evidence = { check: Pick<PlaybookCheck, "findings" | "pence"> } | { pending: PendingRepair }
type Row = {
  projectId: string; contractId: string; created: string; revision: number
  id: string; version: number; clientId: string | null; policy: number
  association: string | null
  latest: Buffer | null; previous: Buffer | null; pending: Buffer | null; latestRevision: number | null
}

// A replacement link to the same client cannot revive a previous approval
// or an in-flight result admitted under the withdrawn association.
export async function playbookAssociation(client: PoolClient, scope: ContractScope, clientId: string | null) {
  if (!clientId) return undefined
  const { rows: [row] } = await client.query<{ association_id: string }>(`
    SELECT association_id FROM crossclause.project_client
    WHERE (organisation_id, project_id, client_id) = ($1,$2,$3)
  `, [scope.organisationId, scope.projectId, clientId])
  return row?.association_id
}

function identity(scope: ContractScope, { playbook, created, version, association }: Basis, clientId: string | null) {
  return [scope.organisationId, scope.actorId, scope.projectId, scope.contractId, playbook.id, created, clientId ?? "", association ?? ""]
    .map(value => value.toLowerCase()).concat(String(playbook.version), String(version)).join("/")
}

function open<T>(secret: string, id: string, purpose: "playbook-assessment" | "playbook-pending", bytes: Buffer | null) {
  if (!bytes) return
  try {
    const entry = openEnvelope<{ id: string; value: T }>(secret, purpose, bytes)
    if (entry.id === id) return entry.value
  } catch {
    // A damaged slot or an unavailable key must not disclose another result.
  }
}

// The model has already returned. Recheck all pins and the current head
// under the same locks used for withdrawal before retaining any evidence.
export async function recordPlaybookReview(pool: Pool, scope: ContractScope, secret: string, basis: Basis,
  evidence: Evidence, guard?: (client: PoolClient, lock: boolean) => Promise<boolean>) {
  if (!secret || !documentConversationsEnabled()) return false
  const { projectId, organisationId, contractId } = scope
  const { playbook, revision, created, version } = basis
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [organisationId])
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('schedule-access:' || $1::uuid::text, 0))",
      [organisationId])
    const keys = [organisationId, projectId, contractId]
    const result = await client.query(`
      SELECT FROM crossclause.contract c
      CROSS JOIN crossclause.project_ai_policy($1,$2) p
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision) = ($1,$2,$3,$4)
        AND extract(epoch FROM c.created_at)::text = $5 AND p.version = $6
        AND (NOT $7::boolean OR ('drafting' = ANY(p.purposes) AND crossclause.can_discuss_contract($1,$2,$3)))
      FOR SHARE OF c
    `, [...keys, revision, created, version, "pending" in evidence])
    if (!result.rowCount) return false
    const books = await selectedPlaybooks(client, scope, secret, [playbook], true)
    if (!books || guard && !await guard(client, true)) return false
    const { clientId } = books[0]
    if (clientId && (!basis.association || await playbookAssociation(client, scope, clientId) !== basis.association)) return false
    const id = identity(scope, basis, clientId)
    const assessment = "check" in evidence && { ...evidence.check, revision, at: new Date().toISOString() }
    const latest = assessment ? sealEnvelope(secret, "playbook-assessment", { id, value: assessment }) : null
    const pending = "pending" in evidence ? sealEnvelope(secret, "playbook-pending", { id, value: evidence.pending }) : null

    // Each slot changes atomically. A second check of the same saved text
    // refreshes the latest result without displacing the comparison revision.
    const saved = await client.query(`
      INSERT INTO crossclause.playbook_record AS r (organisation_id, project_id, contract_id, playbook_id,
        playbook_version, policy_version, client_id, latest_revision, latest, pending)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (organisation_id, project_id, contract_id, actor_id, playbook_id)
      DO UPDATE SET
        previous = CASE WHEN excluded.latest_revision > r.latest_revision THEN r.latest ELSE r.previous END,
        latest_revision = coalesce(excluded.latest_revision, r.latest_revision),
        latest = coalesce(excluded.latest, r.latest),
        pending = coalesce(excluded.pending, r.pending)
      WHERE r.playbook_version = excluded.playbook_version AND r.policy_version = excluded.policy_version
        AND r.client_id IS NOT DISTINCT FROM excluded.client_id
    `, [...keys, playbook.id, playbook.version, version, clientId, latest ? revision : null, latest, pending])
    return saved.rowCount === 1
  })
}

export async function readPlaybookRecords(client: PoolClient, scope: OrganisationScope, secret: string,
  target?: RecordTarget): Promise<PlaybookRecord[]> {
  if (!secret || !documentConversationsEnabled()) return []
  const { rows } = await client.query<Row>(`
    SELECT r.project_id AS "projectId", r.contract_id AS "contractId", c.head_revision AS revision,
      extract(epoch FROM c.created_at)::text AS created, r.playbook_id AS id, r.playbook_version AS version,
      r.client_id AS "clientId", r.policy_version AS policy, r.latest_revision AS "latestRevision",
      r.latest, r.previous, pc.association_id AS association,
      CASE WHEN r.pending IS NOT NULL AND crossclause.can_discuss_contract(r.organisation_id, r.project_id, r.contract_id)
        THEN r.pending END AS pending
    FROM crossclause.playbook_record r JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
    LEFT JOIN crossclause.project_client pc
      ON (pc.organisation_id, pc.project_id, pc.client_id) = (r.organisation_id, r.project_id, r.client_id)
    WHERE r.organisation_id = $1 AND r.actor_id = $2
      ${target ? "AND (r.project_id, r.contract_id, r.playbook_id, r.playbook_version) = ($3,$4,$5,$6)" : ""}
  `, [scope.organisationId, scope.actorId, ...target ? [target.projectId, target.contractId, target.playbook.id, target.playbook.version] : []])
  const records: PlaybookRecord[] = []
  for (const row of rows) {
    const { projectId, contractId, revision, created } = row
    const playbook = { id: row.id, version: row.version }
    const basis = { playbook, revision, created, version: row.policy, association: row.association ?? undefined }
    const id = identity({ ...scope, projectId, contractId }, basis, row.clientId)
    const record: PlaybookRecord = { projectId, contractId, playbook }
    const latest = open<PlaybookCheck>(secret, id, "playbook-assessment", row.latest)
    if (latest && latest.revision === row.latestRevision && latest.revision <= revision) {
      record.latest = latest
      const previous = open<PlaybookCheck>(secret, id, "playbook-assessment", row.previous)
      if (previous && previous.revision < latest.revision) record.previous = previous
    }
    const pending = open<PendingRepair>(secret, id, "playbook-pending", row.pending)
    if (pending && pending.request.revision === revision && pending.expires > Date.now()) record.pending = pending
    if (record.latest || record.pending) records.push(record)
  }
  return records
}

// The decision caller already holds the contract write lock. Pending
// replacements lock that head for reading, so a superseded set cannot win.
export async function currentPlaybookRepair(client: PoolClient, scope: ContractScope, secret: string,
  playbook: PlaybookRef, ticket: string) {
  const [row] = await readPlaybookRecords(client, scope, secret,
    { projectId: scope.projectId, contractId: scope.contractId, playbook })
  return row?.pending?.proposal.ticket === ticket
}

export async function clearPlaybookRepair(client: PoolClient, scope: ContractScope, playbook: PlaybookRef) {
  await client.query(`
    UPDATE crossclause.playbook_record SET pending = NULL
    WHERE (organisation_id, project_id, contract_id, actor_id, playbook_id, playbook_version) = ($1,$2,$3,$4,$5,$6)
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, playbook.id, playbook.version])
}
