// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { validPlaybookInput, type Playbook, type PlaybookCommand, type PlaybookData,
  type PlaybookInput, type PlaybookResult } from "../lib/agent-playbooks.ts"
import { findStarterTemplate } from "../lib/starter-templates.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type Stored = {
  actorId: string
  organisationId: string
  id: string
  version: number
  input: PlaybookInput
}
type Entry = Omit<Stored, "input"> & { sealed: Buffer; clientId: string | null; updatedAt: Date }

const uuid = (id: unknown) => typeof id === "string" && validUuid(id)
const changed = { status: "changed" } as const
const denied = { status: "denied" } as const

function validCommand(command: PlaybookCommand) {
  if (!command || typeof command !== "object") return false
  if (command.action === "list") return exact(command, ["action"])
  if (!uuid(command.id) || !Number.isInteger(command.version) || command.version >= 2_147_483_647) return false
  if (command.action === "save") return command.version >= 0 &&
    exact(command, ["action", "id", "version", "input"]) && validPlaybookInput(command.input)
  return (command.action === "delete" || command.action === "load") && command.version > 0 &&
    exact(command, ["action", "id", "version"])
}

// Scope the client lookup to the agreement in this tab, including when the
// same editor can see other projects in the organisation.
async function context(client: PoolClient, scope: ContractScope, write: boolean) {
  const { organisationId, projectId, contractId } = scope
  if (write) {
    // Serialise link changes with both the old and new scope of a replacement.
    await client.query(`
      SELECT pg_advisory_xact_lock_shared(hashtextextended('project-client-link:' || $1::uuid::text || ':' || $2::uuid::text, 0))
    `, [organisationId, projectId])
  }
  const { rows: [row] } = await client.query<{
    clients: PlaybookData["clients"]; starter: string | null; transaction: string | null
  }>(`
    SELECT set_config('crossclause.playbook_project_id', c.project_id::text, true),
      set_config('crossclause.playbook_contract_id', c.contract_id::text, true),
      c.starter_template_id AS starter, r.drafting_brief->>'transactionType' AS transaction,
      coalesce((
        SELECT json_agg(json_build_object('id', d.client_id, 'name', d.name) ORDER BY d.name, d.client_id)
        FROM crossclause.project_client pc JOIN crossclause.organisation_client d USING (organisation_id, client_id)
        WHERE (pc.organisation_id, pc.project_id) = ($1,$2)
      ), '[]') AS clients
    FROM crossclause.contract c JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1,$2,$3)
      AND r.revision = c.head_revision AND crossclause.can_edit_project($1,$2)
  `, [organisationId, projectId, contractId])
  if (!row) return null
  return { clients: row.clients, contractType: row.transaction || findStarterTemplate(row.starter)?.title || "" }
}

async function mutate(client: PoolClient, scope: ContractScope, secret: string,
  command: Exclude<PlaybookCommand, { action: "list" }>) {
  const organisationId = scope.organisationId.toLowerCase()
  const actorId = scope.actorId.toLowerCase()
  const id = command.id.toLowerCase()
  const input = command.action === "save" ? command.input : null
  const clientId = input?.clientId?.toLowerCase() ?? null
  const sealed = input && sealEnvelope(secret, "agent-playbook", {
    organisationId, actorId, id, version: command.version + 1, input: { ...input, clientId },
  } satisfies Stored)
  const values = [organisationId, id, clientId, sealed]
  const result = command.version === 0
    ? await client.query(`
        INSERT INTO crossclause.agent_playbook (organisation_id, playbook_id, client_id, sealed)
        VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING
      `, values)
    : await client.query(`
        UPDATE crossclause.agent_playbook SET client_id = $3, sealed = $4
        WHERE organisation_id = $1 AND playbook_id = $2 AND version = $5 AND sealed IS NOT NULL
      `, [...values, command.version])
  return result.rowCount === 1
}

async function visible(client: PoolClient, secret: string, ids?: string[], lock = false) {
  const { rows } = await client.query<Entry>(`
    SELECT organisation_id AS "organisationId", actor_id AS "actorId", playbook_id AS id,
      version, client_id AS "clientId", updated_at AS "updatedAt", sealed
    FROM crossclause.agent_playbook WHERE sealed IS NOT NULL
      ${ids ? "AND playbook_id = ANY($1::uuid[])" : ""}
    ORDER BY updated_at DESC, playbook_id ${lock ? "FOR SHARE" : ""}
  `, ids ? [ids] : [])
  const items: Playbook[] = []
  for (const row of rows) {
    try {
      const saved = openEnvelope<Stored>(secret, "agent-playbook", row.sealed)
      if (saved.actorId === row.actorId && saved.organisationId === row.organisationId &&
          saved.id === row.id && saved.version === row.version && validPlaybookInput(saved.input) &&
          saved.input.clientId === row.clientId) {
        items.push({ ...saved.input, id: row.id, version: row.version, updatedAt: row.updatedAt.toISOString() })
      }
    } catch {
      // A damaged envelope or a retired key must not prevent access to other plans.
    }
  }
  return items
}

// Project links are common to its agreements. An editable agreement still
// establishes the database context for each project in the dashboard.
export async function listProjectPlaybooks(client: PoolClient, scope: ContractScope, secret: string) {
  if (!await context(client, scope, false)) return []
  return visible(client, secret)
}

// A review may use only the exact versions selected in this editor. Resolve
// them in request order under RLS and pin both links and rows at reservation.
export async function selectedPlaybooks(client: PoolClient, scope: ContractScope, secret: string,
  refs: readonly Pick<Playbook, "id" | "version">[], lock: boolean) {
  if (!await context(client, scope, lock)) return null
  const items = await visible(client, secret, refs.map(ref => ref.id), lock)
  if (items.length !== refs.length) return null
  const ordered: Playbook[] = []
  for (const ref of refs) {
    const item = items.find(item => item.id === ref.id.toLowerCase() && item.version === ref.version)
    if (!item) return null
    ordered.push(item)
  }
  return ordered
}

export async function managePlaybooks(pool: Pool, scope: ContractScope, secret: string,
  command: PlaybookCommand): Promise<PlaybookResult> {
  if (!documentConversationsEnabled() || !secret ||
    ![scope.actorId, scope.organisationId, scope.projectId, scope.contractId].every(uuid)) return denied
  if (!validCommand(command)) return { status: "invalid" }
  const write = command.action === "save" || command.action === "delete"
  const operation = async (client: PoolClient): Promise<PlaybookResult> => {
    const allowed = await context(client, scope, write)
    if (!allowed) return denied
    if (command.action === "save" && command.input.clientId !== null) {
      const requested = command.input.clientId.toLowerCase()
      if (!allowed.clients.some(item => item.id === requested)) return denied
    }
    if (write && !await mutate(client, scope, secret, command)) return changed
    const items = await visible(client, secret)
    if (command.action === "load" &&
      !items.some(item => item.id === command.id.toLowerCase() && item.version === command.version)) return changed
    return { status: "ok", data: { ...allowed, items } }
  }
  return write ? withOrganisationWrite(pool, scope, operation) : withOrganisationRead(pool, scope, operation, "snapshot")
}
