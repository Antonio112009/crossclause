// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { parseLetterhead, type LetterheadDetails, type RevisionLetterhead } from "../lib/letterheads.ts"
import type { ProjectScope } from "./projects.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type Letterhead = RevisionLetterhead & { createdBy: string; createdAt: Date }
const columns = 'letterhead_id AS id, version, created_by AS "createdBy", created_at AS "createdAt", name, paper, margin, typeface, colour, heading, cover_page AS cover, footer, watermark'

export function listLetterheads(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; version: number; name: string }>(`
      SELECT DISTINCT ON (letterhead_id) letterhead_id AS id, version, name
      FROM crossclause.letterhead_version WHERE organisation_id = $1
      ORDER BY letterhead_id, version DESC
    `, [scope.organisationId])
    return rows.toSorted((left, right) => left.name.localeCompare(right.name, "en-GB"))
  })
}

export function listLetterheadVersions(pool: Pool, scope: OrganisationScope, id: string) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Letterhead>(`
      SELECT ${columns} FROM crossclause.letterhead_version WHERE organisation_id = $1 AND letterhead_id = $2
      ORDER BY version DESC
    `, [scope.organisationId, id])
    return rows
  })
}

export function listProjectLetterheads(pool: Pool, scope: ProjectScope, selected?: { id: string; version: number }) {
  return withOrganisationRead(pool, scope, async client => {
    await client.query("SELECT set_config('crossclause.presentation_project_id', $1, true)", [scope.projectId])
    const { rows } = await client.query<RevisionLetterhead>(`
      SELECT letterhead_id AS id, version, name, paper, margin, typeface, colour, heading, cover_page AS cover, footer, watermark
      FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND crossclause.can_edit_project($1, $2)
        AND ($3::uuid IS NULL OR (letterhead_id = $3 AND version = $4))
      ORDER BY lower(name), letterhead_id, version DESC
    `, [scope.organisationId, scope.projectId, selected?.id ?? null, selected?.version ?? null])
    return rows
  })
}

export async function saveLetterhead(pool: Pool, scope: OrganisationScope, input: {
  id: string; base: number; requestId: string; details: LetterheadDetails
}): Promise<"saved" | "unchanged" | "conflict" | "unavailable"> {
  const { id, base, requestId } = input
  const details = parseLetterhead(input.details)
  if (!details || ![id, requestId].every(validUuid) || !Number.isInteger(base) || base < 0 || base >= 2_147_483_647) return "unavailable"

  const { organisationId, actorId } = scope
  const matches = (entry?: Letterhead) => entry && Boolean(entry.cover) === Boolean(details.cover) && (entry.footer ?? "") === (details.footer ?? "") &&
    (entry.watermark ?? "none") === (details.watermark ?? "none") &&
    Object.entries(details).every(([key, value]) => entry[key as keyof LetterheadDetails] === value)
  return withOrganisationWrite(pool, scope, async client => {
    const owner = await client.query(`
      SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL
    `, [organisationId, actorId])
    if (!owner.rowCount) return "unavailable"

    const priorRequest = await client.query<Letterhead>(`
      SELECT ${columns} FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND request_id = $2
    `, [organisationId, requestId])
    const original = priorRequest.rows[0]
    if (original) return original.id === id.toLowerCase() && original.version === base + 1 &&
      original.createdBy === actorId && matches(original) ? "saved" : "conflict"

    const latest = await client.query<Letterhead>(`
      SELECT ${columns} FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND letterhead_id = $2 ORDER BY version DESC LIMIT 1
    `, [organisationId, id])
    const current = latest.rows[0]
    if (base !== (current?.version ?? 0)) return "conflict"
    if (matches(current)) return "unchanged"

    const result = await client.query(`
      INSERT INTO crossclause.letterhead_version
        (organisation_id, letterhead_id, version, request_id, created_by, name, paper, margin, typeface, colour, heading, cover_page, footer, watermark)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT DO NOTHING
    `, [organisationId, id, base + 1, requestId, actorId, details.name, details.paper,
      details.margin, details.typeface, details.colour, details.heading, Boolean(details.cover), details.footer ?? "", details.watermark ?? "none"])
    if (result.rowCount) return "saved"

    const retry = await client.query<Letterhead>(`
      SELECT ${columns} FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND letterhead_id = $2 AND version = $3 AND request_id = $4 AND created_by = $5
    `, [organisationId, id, base + 1, requestId, actorId])
    return matches(retry.rows[0]) ? "saved" : "conflict"
  })
}
