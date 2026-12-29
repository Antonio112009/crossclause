// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { readDraft } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import { governingLawName, parseGoverningLaw } from "../lib/governing-law.ts"
import type { ContractTab, readContractTab } from "../lib/contract-tabs.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type Target = NonNullable<ReturnType<typeof readContractTab>>

const visibleRevisionSources = `
  FROM unnest($2::uuid[], $3::uuid[], $4::integer[]) WITH ORDINALITY AS requested(project_id, contract_id, revision, position)
  JOIN crossclause.contract AS contract ON contract.organisation_id = $1
    AND (contract.project_id, contract.contract_id) = (requested.project_id, requested.contract_id)
  JOIN crossclause.project AS project ON
    (project.organisation_id, project.project_id) = (contract.organisation_id, contract.project_id)
  JOIN crossclause.contract_revision AS revision ON
    (revision.organisation_id, revision.project_id, revision.contract_id) = (contract.organisation_id, contract.project_id, contract.contract_id)
    AND revision.revision = COALESCE(requested.revision, contract.head_revision)
`

function targetParameters(scope: OrganisationScope, targets: readonly Target[]) {
  return [scope.organisationId, targets.map(tab => tab.projectId), targets.map(tab => tab.contractId), targets.map(tab => tab.revision)]
}

export function readVisibleContractTabs(pool: Pool, scope: OrganisationScope, targets: readonly Target[]) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ ordinal: number; title: string; projectName: string }>(`
      SELECT requested.position::integer AS ordinal, contract.title, project.name AS "projectName"
      ${visibleRevisionSources}
      ORDER BY requested.position
    `, targetParameters(scope, targets))
    return rows.map(({ ordinal, title, projectName }): ContractTab => {
      const { href, revision } = targets[ordinal - 1]
      return { href, title, projectName, revision }
    })
  })
}

export function readContractComparison(pool: Pool, scope: OrganisationScope, targets: readonly [Target, Target]) {
  const [left, right] = targets
  if (left.projectId === right.projectId && left.contractId === right.contractId) return Promise.resolve(null)
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{
      title: string; project: string; revision: number; draft: unknown; lawCode: string | null; lawCustomName: string | null
    }>(`
      SELECT contract.title, project.name AS project, revision.revision, revision.draft,
        revision.governing_law_code AS "lawCode", revision.governing_law_custom_name AS "lawCustomName"
      ${visibleRevisionSources}
      ORDER BY requested.position
    `, targetParameters(scope, targets))
    if (rows.length !== 2) return null
    return rows.map(({ title, project, revision, draft, lawCode, lawCustomName }, index) => ({
      title, project, revision, draft: readDraft(JSON.stringify(draft)),
      href: contractLink(targets[index].href.split("?", 1)[0], { revision }),
      law: governingLawName(parseGoverningLaw(lawCode, lawCustomName) ?? null),
    }))
  })
}
