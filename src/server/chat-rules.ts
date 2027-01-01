// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { RuleRequest, RuleResult, RuleSummary } from "../lib/chat-rules.ts"
import type { ExperienceOutcome, ExperienceRule } from "../lib/company-experience.ts"
import { readChatScope } from "./chat-activity.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { activeExperienceRule, activeExperienceRules } from "./company-experience.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"

function version(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
}

export function isRuleRequest(input: Record<string, unknown>): input is RuleRequest {
  const count = Object.keys(input).length
  return typeof input.conversation === "string" && validUuid(input.conversation) && version(input.revision) &&
    (count === 2 || (count === 4 && typeof input.id === "string" && validUuid(input.id) && version(input.version)))
}

function summary(rule: ExperienceRule): RuleSummary {
  const { id, version, topic, scope } = rule
  return { id, version, topic, scope, title: rule.topic === "custom" ? rule.custom.title : null }
}

export async function chatRules(pool: Pool, scope: ContractScope, input: RuleRequest): Promise<RuleResult | null> {
  if (!documentConversationsEnabled() || !isRuleRequest(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { conversation, revision } = input
    const anchor = await readChatScope(client, scope, { conversation, revision, scope: "organisation" })
    if (!anchor) return null
    const common = { organisation: anchor.name, revision }
    if (!input.id) return { ...common, rules: (await activeExperienceRules(client, scope.organisationId)).map(summary) }

    const rule = await activeExperienceRule(client, scope.organisationId, input.id, input.version)
    if (!rule) return null
    const { rows: [outcome] } = await client.query<ExperienceOutcome>(`
      SELECT status, missing, clauses FROM crossclause.contract_experience_check
      WHERE (organisation_id, project_id, contract_id, revision, rule_id, version) = ($1, $2, $3, $4, $5, $6)
    `, [scope.organisationId, scope.projectId, scope.contractId, revision, rule.id, rule.version])
    return {
      ...common, outcome: outcome ?? null,
      rule: {
        ...summary(rule), safeguards: rule.safeguards,
        custom: rule.topic === "custom" ? {
          event: rule.custom.event, questions: rule.custom.criteria.map(criterion => criterion.question),
        } : undefined,
      },
    }
  }, "snapshot")
}
