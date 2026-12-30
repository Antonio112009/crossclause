// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import {
  legalBookmarkInput, type LegalBookmark, type LegalBookmarkAction, type LegalBookmarkResult,
} from "../lib/legal-bookmarks.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

async function list(client: PoolClient, keys: string[]): Promise<LegalBookmarkResult> {
  const { rows: [row] } = await client.query<{ items: LegalBookmark[] }>(`
    SELECT coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', bookmark_id, 'title', title, 'url', url, 'note', note,
        'kind', CASE WHEN url LIKE 'https://www.legislation.gov.uk/%' THEN 'legislation' ELSE 'judgment' END)
        ORDER BY saved_at DESC, bookmark_id)
      FROM crossclause.contract_legal_bookmark
      WHERE (organisation_id, project_id, contract_id, actor_id) = ($1, $2, $3, $4)
    ), '[]'::jsonb) AS items
    FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      AND crossclause.has_project_editor_grant($1, $2)
  `, keys)
  return row ? { status: "ok", items: row.items } : { status: "unavailable" }
}

export async function manageLegalBookmarks(
  pool: Pool, scope: ContractScope, action: LegalBookmarkAction,
): Promise<LegalBookmarkResult> {
  if (!documentConversationsEnabled()) return { status: "unavailable" }
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
  if (!keys.every(id => typeof id === "string" && validUuid(id)) || !action || typeof action !== "object" ||
      Array.isArray(action) || !Object.hasOwn(action, "type")) return { status: "invalid" }
  const fields = Object.keys(action)
  if (action.type === "list") {
    if (fields.length !== 1) return { status: "invalid" }
    return withOrganisationRead(pool, scope, client => list(client, keys))
  }
  const addition = action.type === "add" && fields.length === 4 && ["url", "title", "note"].every(key => fields.includes(key))
    ? legalBookmarkInput(action) : null
  const removal = action.type === "remove" && fields.length === 2 && fields.includes("id") && typeof action.id === "string" &&
    validUuid(action.id) ? action.id : null
  if (!addition && !removal) return { status: "invalid" }

  return withOrganisationWrite<LegalBookmarkResult>(pool, scope, async client => {
    // Serialise this person's slot allocation and removals without locking the agreement for other editors.
    const access = await client.query(`
      SELECT pg_advisory_xact_lock(hashtextextended('legal-bookmarks:' || $4::text, 0))
      FROM crossclause.contract
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND crossclause.can_edit_project($1, $2)
    `, [...keys.slice(0, 3), keys.join(":").toLowerCase()])
    if (!access.rowCount) return { status: "unavailable" }
    if (addition) {
      const inserted = await client.query(`
        INSERT INTO crossclause.contract_legal_bookmark (organisation_id, project_id, contract_id, slot, url, title, note)
        SELECT $1::uuid, $2::uuid, $3::uuid, available.slot::smallint, $5, $6, $7
        FROM generate_series(1, 100) AS available(slot)
        WHERE NOT EXISTS (SELECT FROM crossclause.contract_legal_bookmark b
          WHERE (b.organisation_id, b.project_id, b.contract_id, b.actor_id, b.slot) = ($1, $2, $3, $4, available.slot))
        ORDER BY available.slot LIMIT 1
        ON CONFLICT DO NOTHING
      `, [...keys, addition.url, addition.title, addition.note])
      const current = await list(client, keys)
      if (inserted.rowCount || current.status !== "ok") return current
      const existing = current.items.find(item => item.url === addition.url)
      if (!existing) return { status: "limit" }
      return existing.title === addition.title && existing.note === addition.note ? current : { status: "duplicate" }
    }
    await client.query(`
      DELETE FROM crossclause.contract_legal_bookmark
      WHERE (organisation_id, project_id, contract_id, actor_id, bookmark_id) = ($1, $2, $3, $4, $5)
    `, [...keys, removal])
    return list(client, keys)
  })
}
