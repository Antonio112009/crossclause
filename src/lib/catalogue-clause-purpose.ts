// SPDX-License-Identifier: AGPL-3.0-only
export const catalogueClausePurposes = ["payment", "acceptance", "termination"] as const
export type CatalogueClausePurpose = (typeof catalogueClausePurposes)[number]

type CatalogueClause = readonly [starter: string, version: number, heading: string]

const clausesByPurpose: Record<CatalogueClausePurpose, readonly CatalogueClause[]> = {
  payment: [
    ["msa", 1, "Fees and expenses"],
    ["sow", 1, "Fees and payment"],
    ["software-development", 1, "Fees and changes"],
    ["consultancy", 1, "Fees and expenses"],
    ["maintenance-support", 1, "Fees"],
    ["ip-assignment", 1, "Payment"],
    ["saas", 1, "Subscription and fees"],
    ["licence", 1, "Fees and reporting"],
    ["termination", 1, "Outstanding work and payments"],
  ],
  acceptance: [
    ["sow", 1, "Acceptance"],
    ["software-development", 1, "Testing and acceptance"],
  ],
  termination: [
    ["msa", 1, "Term and exit"],
    ["software-development", 1, "Exit"],
    ["consultancy", 1, "Term and handover"],
    ["maintenance-support", 1, "Escalation and exit"],
    ["saas", 1, "Exit and data return"],
    ["licence", 1, "End of licence"],
    ["termination", 1, "Agreement and termination date"],
  ],
}

export function catalogueClausesForPurpose(purpose: CatalogueClausePurpose) {
  return clausesByPurpose[purpose].map(([starter, version, heading]) => ({ starter, version, heading }))
}

export function parseCatalogueClausePurpose(value: unknown) {
  return value === null || value === "" ? null : catalogueClausePurposes.find(purpose => purpose === value)
}
