// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { DealDecision } from "../lib/deal-consistency.ts"
import type { ContractScope } from "./contracts.ts"
import { dealCurrent } from "./deal-sources.ts"
import type { DealBatch } from "./deal-ticket.ts"
import { withOrganisationWrite } from "./organisations.ts"
import { commitReviewSet } from "./review-proposal-set.ts"

export function commitDeal(pool: Pool, scope: ContractScope, batch: DealBatch, input: DealDecision) {
  return withOrganisationWrite(pool, scope, client => commitReviewSet(client, scope, batch, input, {
    fields: ["question", "document", "deal"],
    // The organisation and target locks already exclude new negotiation
    // rounds. Hold each source head until commit. On a retry the accepted
    // revision itself has advanced the head, so check the recorded set.
    current: async retry => retry || dealCurrent(client, scope, batch.request, true),
  }))
}
