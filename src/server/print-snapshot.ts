// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clientDraftFromEditor } from "../lib/contract.ts"
import { renderPrintDocument } from "../lib/print-document.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { validUuid } from "./organisations.ts"

export async function readPrintSnapshot(pool: Pool, scope: ContractScope, snapshotId: string) {
  if (!validUuid(snapshotId)) return null
  const snapshot = await readContractSnapshot(pool, scope, snapshotId)
  if (!snapshot) return null
  const contract = await readContract(pool, scope, snapshot.revision)
  if (!contract?.canEdit) return null
  return { snapshot, contract }
}

export function renderPrintSnapshot({ contract }: NonNullable<Awaited<ReturnType<typeof readPrintSnapshot>>>) {
  return renderPrintDocument(clientDraftFromEditor(contract.draft, { title: contract.title, supplier: "", client: "" }))
}
