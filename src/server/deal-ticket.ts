// SPDX-License-Identifier: AGPL-3.0-only
import type { DealEdit, DealRequest, DealTarget } from "../lib/deal-consistency.ts"
import { reviewTickets } from "./review-ticket.ts"

type Basis = { request: DealRequest; created: string; version: number }
export type DealBasis = Basis & { targets: DealTarget[]; digest: string }
export type DealBatch = Basis & { batch: string; edits: DealEdit[]; model: string; replayApproval?: string }

// Separate domains so a comparison cannot be submitted as an acceptance.
export const comparison = reviewTickets<DealBasis>("deal-comparison-v1")
export const proposal = reviewTickets<DealBatch>("deal-proposal-v1")
