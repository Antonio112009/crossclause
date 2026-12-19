// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { letterheadBodySize, letterheadListIndent, parseLetterhead, type LetterheadDetails, type RevisionLetterhead } from "../lib/letterheads.ts"
import type { ProjectScope } from "./projects.ts"
import { normaliseLetterheadLogo } from "./letterhead-logo.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type Letterhead = RevisionLetterhead & { createdBy: string; createdAt: Date }
const styleColumns = `name, paper, margin, typeface, colour, heading, cover_page AS cover, footer, watermark,
  logo_sha256 AS "logoSha256", show_contents AS contents, body_font_half_points::float8 / 2 AS "bodyFontSize",
  running_header AS "runningHeader", logo_alignment AS "logoAlignment", list_indent_points AS "listIndent",
  footnote_font_half_points::float8 / 2 AS "footnoteFontSize"`
const columns = `letterhead_id AS id, version, created_by AS "createdBy", created_at AS "createdAt", ${styleColumns}`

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
      SELECT letterhead_id AS id, version, ${styleColumns}
      FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND crossclause.can_edit_project($1, $2)
        AND ($3::uuid IS NULL OR (letterhead_id = $3 AND version = $4))
      ORDER BY lower(name), letterhead_id, version DESC
    `, [scope.organisationId, scope.projectId, selected?.id ?? null, selected?.version ?? null])
    return rows
  })
}

export async function saveLetterhead(pool: Pool, scope: OrganisationScope, input: {
  id: string; base: number; requestId: string; details: LetterheadDetails; logo?: File | null
}): Promise<"saved" | "unchanged" | "conflict" | "unavailable" | "invalidLogo"> {
  const { id, base, requestId } = input
  const details = parseLetterhead(input.details)
  if (!details || ![id, requestId].every(validUuid) || !Number.isInteger(base) || base < 0 || base >= 2_147_483_647) return "unavailable"

  const { organisationId, actorId } = scope
  return withOrganisationWrite(pool, scope, async client => {
    const owner = await client.query(`
      SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL
    `, [organisationId, actorId])
    if (!owner.rowCount) return "unavailable"

    const uploaded = input.logo ? await normaliseLetterheadLogo(input.logo) : null
    if (input.logo && !uploaded) return "invalidLogo"
    const originalLogo = input.logo === undefined && base > 0 ? await client.query<{ sha256: string | null }>(`
      SELECT logo_sha256 AS sha256 FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND letterhead_id = $2 AND version = $3
    `, [organisationId, id, base]) : null
    const sha256 = uploaded?.sha256 ?? originalLogo?.rows[0]?.sha256 ?? null
    const matches = (entry?: Letterhead) => entry && Boolean(entry.cover) === Boolean(details.cover) &&
      Boolean(entry.contents) === Boolean(details.contents) && (entry.footer ?? "") === (details.footer ?? "") && (entry.watermark ?? "none") === (details.watermark ?? "none") &&
      (entry.runningHeader ?? "") === (details.runningHeader ?? "") && (entry.logoSha256 ?? null) === sha256 &&
      (entry.logoAlignment ?? "automatic") === (details.logoAlignment ?? "automatic") &&
      (entry.bodyFontSize ?? letterheadBodySize.default) === (details.bodyFontSize ?? letterheadBodySize.default) &&
      (entry.listIndent ?? letterheadListIndent.default) === (details.listIndent ?? letterheadListIndent.default) &&
      (entry.footnoteFontSize ?? undefined) === details.footnoteFontSize &&
      Object.entries(details).every(([key, value]) => key === "logoSha256" || entry[key as keyof LetterheadDetails] === value)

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
        (organisation_id, letterhead_id, version, request_id, created_by, name, paper, margin, typeface, colour, heading, cover_page, footer, watermark, logo_sha256, show_contents, body_font_half_points, running_header, logo_alignment,
          list_indent_points, footnote_font_half_points)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      ON CONFLICT DO NOTHING
    `, [organisationId, id, base + 1, requestId, actorId, details.name, details.paper,
      details.margin, details.typeface, details.colour, details.heading, Boolean(details.cover), details.footer ?? "", details.watermark ?? "none",
      sha256, Boolean(details.contents), (details.bodyFontSize ?? letterheadBodySize.default) * 2, details.runningHeader ?? "",
      details.logoAlignment ?? "automatic", details.listIndent ?? letterheadListIndent.default,
      details.footnoteFontSize === undefined ? null : details.footnoteFontSize * 2])
    if (result.rowCount) {
      if (uploaded) {
        await client.query(`
          INSERT INTO crossclause.letterhead_logo (organisation_id, sha256, png, width, height, created_by)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (organisation_id, sha256) DO NOTHING
        `, [organisationId, uploaded.sha256, uploaded.png, uploaded.width, uploaded.height, actorId])
      }
      return "saved"
    }

    const retry = await client.query<Letterhead>(`
      SELECT ${columns} FROM crossclause.letterhead_version
      WHERE organisation_id = $1 AND letterhead_id = $2 AND version = $3 AND request_id = $4 AND created_by = $5
    `, [organisationId, id, base + 1, requestId, actorId])
    return matches(retry.rows[0]) ? "saved" : "conflict"
  })
}
