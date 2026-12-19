// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { projectTemplateDraftingFields, validateProjectTemplateOutline, type ProjectTemplateOutline, type RequiredProjectOutline } from "../lib/project-template-outlines.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"
import type { ContractScope } from "./contracts.ts"

type TemplateVersion = { id: string; version: number }
export type ProjectTemplate = ProjectTemplateOutline & TemplateVersion & { availabilityVersion: number; withdrawn: boolean }

const selectedVersions = `
  SELECT template.organisation_id, template.project_id, template.template_id AS id,
    template.version, template.name, template.purpose, template.headings, template.heading_depths AS "headingDepths",
    template.required_fields AS "requiredFields", template.required_sections AS "requiredSections", template.drafting_defaults AS "draftingDefaults", template.clause_texts AS "clauseTexts",
    coalesce(availability.availability_version, 0) AS "availabilityVersion",
    coalesce(availability.withdrawn, false) AS withdrawn
  FROM crossclause.project_template AS template
  LEFT JOIN crossclause.project_template_availability AS availability
    ON (availability.organisation_id, availability.project_id, availability.template_id, availability.template_version) =
      (template.organisation_id, template.project_id, template.template_id, template.version)
`

export function readRequiredFieldsForContract(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Pick<ProjectTemplate, "name" | "version" | "requiredFields">>(`
      SELECT template.name, template.version, template.required_fields AS "requiredFields"
      FROM crossclause.contract AS contract
      JOIN crossclause.project_template AS template
        ON (template.organisation_id, template.project_id, template.template_id, template.version)
          = (contract.organisation_id, contract.project_id, contract.project_template_id, contract.project_template_version)
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project(contract.organisation_id, contract.project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows[0] ?? null
  })
}

export function readRequiredOutlineForContract(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ outline: RequiredProjectOutline | null }>(`
      SELECT required_outline AS outline FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows[0]?.outline ?? null
  })
}

export function listProjectTemplates(pool: Pool, scope: ProjectScope, includeWithdrawn = false) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectTemplate & { latestVersion: number }>(`
      SELECT id, version, name, purpose, headings, "headingDepths", "requiredFields", "requiredSections", "draftingDefaults", "clauseTexts", "availabilityVersion", withdrawn, "latestVersion"
      FROM (
        SELECT template.*, max(version) OVER (PARTITION BY id) AS "latestVersion"
        FROM (${selectedVersions}) AS template
        WHERE organisation_id = $1 AND project_id = $2
      ) AS versions
      WHERE $3::boolean OR NOT withdrawn
      ORDER BY name, id, version DESC
    `, [scope.organisationId, scope.projectId, includeWithdrawn])
    return rows
  })
}

async function readProjectTemplate(client: PoolClient, scope: ProjectScope, source: TemplateVersion) {
  const { rows } = await client.query<ProjectTemplate>(`
    SELECT id, version, name, purpose, headings, "headingDepths", "requiredFields", "requiredSections", "draftingDefaults", "clauseTexts", "availabilityVersion", withdrawn
    FROM (${selectedVersions}) AS template
    WHERE organisation_id = $1 AND project_id = $2 AND id = $3 AND version = $4
  `, [scope.organisationId, scope.projectId, source.id, source.version])
  return rows[0] ?? null
}

export async function lockAndReadProjectTemplate(client: PoolClient, scope: ProjectScope, source: TemplateVersion) {
  const key = ["project-template", scope.organisationId, scope.projectId, source.id, source.version].join(":").toLowerCase()
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key])
  return readProjectTemplate(client, scope, source)
}

export function setProjectTemplateAvailability(pool: Pool, scope: ProjectScope, source: TemplateVersion,
  input: { base: number; requestId: string; withdrawn: boolean }) {
  const { base, requestId, withdrawn } = input
  if (![scope.projectId, source.id, requestId].every(validUuid) || !Number.isInteger(source.version) ||
    source.version < 1 || source.version > 2_147_483_647 || !Number.isInteger(base) || base < 0 || base >= 2_147_483_647 ||
    typeof withdrawn !== "boolean") return Promise.resolve("unavailable" as const)

  return withOrganisationWrite(pool, scope, async client => {
    const { rows: [owner] } = await client.query(`
      SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL
        AND crossclause.can_edit_project($1, $3)
    `, [scope.organisationId, scope.actorId, scope.projectId])
    if (!owner) return "unavailable" as const
    const template = await lockAndReadProjectTemplate(client, scope, source)
    if (!template) return "unavailable" as const

    const key = [scope.organisationId, scope.projectId, source.id, source.version]
    const { rows: [retry] } = await client.query<{ version: number; actor: string }>(`
      SELECT availability_version AS version, recorded_by AS actor
      FROM crossclause.project_template_availability_event
      WHERE organisation_id = $1 AND project_id = $2 AND template_id = $3 AND template_version = $4 AND request_id = $5
    `, [...key, requestId])
    if (retry) return retry.version === base + 1 && (retry.version % 2 === 1) === withdrawn &&
      retry.actor === scope.actorId.toLowerCase() ? "saved" as const : "conflict" as const
    if (template.availabilityVersion !== base) return "conflict" as const
    if (template.withdrawn === withdrawn) return "saved" as const

    await client.query(`
      INSERT INTO crossclause.project_template_availability_event
        (organisation_id, project_id, template_id, template_version, availability_version, request_id, recorded_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, [...key, base + 1, requestId, scope.actorId])
    return "saved" as const
  })
}

function sameOutline(left: ProjectTemplateOutline, right: ProjectTemplateOutline) {
  return left.name === right.name && left.purpose === right.purpose &&
    left.headings.length === right.headings.length && left.headings.every((heading, index) =>
      heading === right.headings[index] && (left.headingDepths?.[index] ?? 0) === (right.headingDepths?.[index] ?? 0)) &&
    left.requiredFields.length === right.requiredFields.length && left.requiredFields.every((name, index) => name === right.requiredFields[index]) &&
    JSON.stringify(left.requiredSections ?? []) === JSON.stringify(right.requiredSections ?? []) &&
    JSON.stringify(left.clauseTexts ?? []) === JSON.stringify(right.clauseTexts ?? []) &&
    projectTemplateDraftingFields.every(({ name }) => left.draftingDefaults?.[name] === right.draftingDefaults?.[name])
}

export function createProjectTemplate(pool: Pool, scope: ProjectScope, id: string,
  input: Omit<ProjectTemplateOutline, "requiredFields"> & { requiredFields?: ProjectTemplateOutline["requiredFields"] }) {
  const template = validateProjectTemplateOutline(input)
  if (!validUuid(id) || !template) return Promise.resolve(null)
  const { name, purpose, headings, requiredFields, headingDepths, requiredSections = [], draftingDefaults = {}, clauseTexts = [] } = template
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<ProjectTemplate>(`
      INSERT INTO crossclause.project_template (organisation_id, project_id, template_id, version, name, purpose, headings, required_fields,
        created_by, heading_depths, required_sections, drafting_defaults, clause_texts)
      SELECT $1::uuid, $2::uuid, $3::uuid, 1, $4, $5, $6, $7, $8, $9, $10, $11, $12
      WHERE crossclause.can_edit_project($1, $2)
      ON CONFLICT (organisation_id, project_id, template_id, version) DO NOTHING
      RETURNING template_id AS id, version, name, purpose, headings, heading_depths AS "headingDepths", required_fields AS "requiredFields",
        required_sections AS "requiredSections", drafting_defaults AS "draftingDefaults", clause_texts AS "clauseTexts", 0 AS "availabilityVersion", false AS withdrawn
    `, [scope.organisationId, scope.projectId, id, name, purpose, headings, requiredFields, scope.actorId, headingDepths ?? null, requiredSections, draftingDefaults, clauseTexts])
    if (rows[0]) return rows[0]

    const previous = await readProjectTemplate(client, scope, { id, version: 1 })
    return previous && sameOutline(previous, template) ? previous : null
  })
}

export function publishProjectTemplateVersion(pool: Pool, scope: ProjectScope, source: TemplateVersion,
  input: { requestId: string; availabilityVersion: number; outline: ProjectTemplateOutline }): Promise<number | "conflict" | "unavailable"> {
  const { requestId, availabilityVersion } = input
  const outline = validateProjectTemplateOutline(input.outline)
  if (![scope.projectId, source.id, requestId].every(validUuid) || !outline || !Number.isInteger(source.version) ||
    source.version < 1 || source.version >= 2_147_483_647) return Promise.resolve("unavailable")

  return withOrganisationWrite(pool, scope, async client => {
    const base = await lockAndReadProjectTemplate(client, scope, source)
    if (!base) return "unavailable"
    const key = [scope.organisationId, scope.projectId, source.id]
    const version = source.version + 1
    const { rows: [retry] } = await client.query<ProjectTemplateOutline & { version: number; author: string }>(`
      SELECT version, name, purpose, headings, heading_depths AS "headingDepths", required_fields AS "requiredFields",
        required_sections AS "requiredSections", drafting_defaults AS "draftingDefaults", clause_texts AS "clauseTexts", created_by AS author
      FROM crossclause.project_template
      WHERE (organisation_id, project_id, template_id, publication_request_id) = ($1, $2, $3, $4)
    `, [...key, requestId])
    if (retry) return retry.version === version && retry.author === scope.actorId.toLowerCase() && sameOutline(retry, outline)
      ? retry.version : "conflict"
    if (base.withdrawn || base.availabilityVersion !== availabilityVersion) return "conflict"

    const written = await client.query(`
      INSERT INTO crossclause.project_template (organisation_id, project_id, template_id, version, name, purpose, headings,
        required_fields, created_by, publication_request_id, heading_depths, required_sections, drafting_defaults, clause_texts)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
      WHERE crossclause.can_edit_project($1, $2)
      ON CONFLICT DO NOTHING
    `, [...key, version, outline.name, outline.purpose, outline.headings, outline.requiredFields, scope.actorId, requestId, outline.headingDepths ?? null,
      outline.requiredSections ?? [], outline.draftingDefaults ?? {}, outline.clauseTexts ?? []])
    return written.rowCount === 1 ? version : "conflict"
  })
}
