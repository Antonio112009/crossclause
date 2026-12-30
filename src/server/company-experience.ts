// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import {
  parseExperienceCommand, type ExperienceCommand, type ExperienceFinding, type ExperienceResponse, type ExperienceRule,
} from "../lib/company-experience.ts"
import type { OrderedDraft } from "../lib/contract.ts"
import { prepareExperience } from "../lib/experience-rules.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

// Select the latest version before filtering by state. A pause or withdrawal
// must never uncover an older active version.
const latestRules = `
  SELECT DISTINCT ON (rule_id) rule_id AS id, version, state, topic, scope, safeguards, recorded_at
  FROM crossclause.company_experience_rule WHERE organisation_id = $1
  ORDER BY rule_id, version DESC
`

async function appendRule(
  client: PoolClient, scope: ContractScope, command: Exclude<ExperienceCommand, { action: "read" }>,
): Promise<boolean> {
  const state = { activate: "active", propose: "proposed", pause: "paused", withdraw: "withdrawn" }[command.action]
  const spec = "spec" in command ? command.spec : null
  if (command.version === 2_147_483_647) return false
  // The trigger checks the predecessor, permitted transition and limit under
  // the same organisation lock. A pause or withdrawal preserves all choices.
  const result = await client.query(`
    INSERT INTO crossclause.company_experience_rule (organisation_id, rule_id, version, state, topic, scope, safeguards)
    SELECT c.organisation_id, $4::uuid, $5::integer + 1, $6, coalesce($7, prior.topic),
      coalesce($8, prior.scope), coalesce($9, prior.safeguards)
    FROM crossclause.contract c
    LEFT JOIN crossclause.company_experience_rule prior
      ON (prior.organisation_id, prior.rule_id, prior.version) = (c.organisation_id, $4, $5)
    WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1, $2, $3)
      AND crossclause.can_edit_project($1, $2) AND ($5 = 0 OR prior.version IS NOT NULL)
    ON CONFLICT DO NOTHING
  `, [scope.organisationId, scope.projectId, scope.contractId, command.id, command.version, state,
    spec?.topic, spec?.scope, spec?.safeguards])
  return result.rowCount === 1
}

export async function manageCompanyExperience(
  pool: Pool, scope: ContractScope, command: ExperienceCommand,
): Promise<ExperienceResponse> {
  const request = parseExperienceCommand(command)
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
  if (!request || !keys.every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const transaction = request.action === "read" ? withOrganisationRead : withOrganisationWrite
  try {
    return await transaction<ExperienceResponse>(pool, scope, async client => {
      if (request.action !== "read") {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('company-experience:' || $1::uuid::text, 0))",
          [scope.organisationId])
      }
      const { rows: [access] } = await client.query<{ owner: boolean; revision: number }>(`
        SELECT m.permission_role = 'owner' AS owner, r.revision
        FROM crossclause.contract c
        JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
        JOIN crossclause.membership m ON m.organisation_id = c.organisation_id AND m.account_id = $4
        WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1, $2, $3)
          AND r.revision = coalesce($5, c.head_revision) AND m.revoked_at IS NULL
          AND crossclause.can_edit_project($1, $2)
      `, [...keys, request.action === "read" ? request.revision : null])
      if (!access) return { status: "denied" }
      if (request.action !== "read") {
        if (!access.owner && request.action !== "propose") return { status: "denied" }
        if (!await appendRule(client, scope, request)) return { status: "conflict" }
      }

      const { rows: rules } = await client.query<ExperienceRule>(`
        SELECT id, version, state, topic, scope, safeguards FROM (${latestRules}) latest
        ORDER BY recorded_at DESC, id
      `, [scope.organisationId])
      const { rows: findings } = await client.query<ExperienceFinding>(`
        SELECT f.revision, f.status, f.missing, f.clauses, jsonb_build_object(
          'id', r.rule_id, 'version', r.version, 'state', r.state, 'topic', r.topic,
          'scope', r.scope, 'safeguards', r.safeguards
        ) AS rule
        FROM crossclause.contract_experience_check f
        JOIN crossclause.company_experience_rule r USING (organisation_id, rule_id, version)
        WHERE (f.organisation_id, f.project_id, f.contract_id, f.revision) = ($1, $2, $3, $4)
        ORDER BY r.recorded_at DESC, r.rule_id
      `, [...keys.slice(0, 3), access.revision])
      return { status: "ready", ...access, rules, findings }
    })
  } catch {
    return { status: "unavailable" }
  }
}

// Called by the revision writer in its own transaction. Storage errors must
// propagate so a retry cannot observe a revision with only partial evidence.
export async function recordCompanyChecks(
  client: PoolClient, scope: ContractScope, revision: number, draft: OrderedDraft,
): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('company-experience:' || $1::uuid::text, 0))",
    [scope.organisationId])
  const { rows: rules } = await client.query<ExperienceRule>(`
    SELECT id, version, state, topic, scope, safeguards FROM (${latestRules}) latest
    WHERE state = 'active'
  `, [scope.organisationId])
  if (!rules.length) return
  const evaluate = prepareExperience(draft)
  const records = rules.map(rule => ({ rule_id: rule.id, version: rule.version, ...evaluate(rule) }))
  const inserted = await client.query(`
    INSERT INTO crossclause.contract_experience_check
      (organisation_id, project_id, contract_id, revision, rule_id, version, status, missing, clauses)
    SELECT $1, $2, $3, $4, rule_id, version, status, missing, clauses
    FROM jsonb_to_recordset($5::jsonb) AS checks(rule_id uuid, version integer, status text, missing text[], clauses jsonb)
  `, [scope.organisationId, scope.projectId, scope.contractId, revision, JSON.stringify(records)])
  if (inserted.rowCount !== records.length) throw Error("Incomplete company checks")
}
