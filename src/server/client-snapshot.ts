// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clientDraftFromEditor } from "../lib/contract.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { validUuid } from "./organisations.ts"

export async function readClientSnapshot(pool: Pool, scope: ContractScope, snapshotId: string) {
  if (!validUuid(snapshotId)) return null
  const snapshot = await readContractSnapshot(pool, scope, snapshotId)
  if (!snapshot) return null
  const source = await readClientRevision(pool, scope, snapshot.revision)
  return source ? { snapshot, ...source } : null
}

export async function readClientRevision(pool: Pool, scope: ContractScope, revision: number, { requireEdit = false } = {}) {
  const contract = await readContract(pool, scope, revision, { requireEdit })
  if (!contract?.canExport) return null
  return {
    draft: clientDraftFromEditor(contract.draft, { title: contract.title, supplier: "", client: "" }),
    letterhead: contract.letterhead ?? undefined,
  }
}
