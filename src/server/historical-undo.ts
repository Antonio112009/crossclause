// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { previewHistoricalUndo } from "../lib/historical-undo.ts"
import { readContract, saveContract, type ContractScope, type SaveResult } from "./contracts.ts"
import { validUuid } from "./organisations.ts"

export async function applyHistoricalUndo(pool: Pool, scope: ContractScope, input: {
  revision: number; base: number; requestId: string
}): Promise<SaveResult | { status: "blocked" }> {
  const { revision, base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(revision) || !Number.isInteger(base) ||
    revision < 2 || base < revision || base >= 2_147_483_647) return { status: "unavailable" }
  const [before, changed, current] = await Promise.all([
    readContract(pool, scope, revision - 1), readContract(pool, scope, revision), readContract(pool, scope, base),
  ])
  if (!before?.canEdit || !changed?.canEdit || !current?.canEdit) return { status: "unavailable" }
  const inverse = previewHistoricalUndo(before.draft, changed.draft, current.draft)
  if (inverse.status !== "ready" || !inverse.changes.length) return { status: "blocked" }
  return saveContract(pool, scope, { requestId, base, draft: inverse.draft }, { kind: "undo", revision })
}
