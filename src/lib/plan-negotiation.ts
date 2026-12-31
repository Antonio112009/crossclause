// SPDX-License-Identifier: AGPL-3.0-only
import { isClauseId } from "./contract.ts"
import { incomingLimit } from "./negotiation.ts"

export type PlanNegotiationInput = {
  clause: string
  incoming: string
  confirmed: boolean
}

// Only a replacement explicitly checked against the current sent revision can
// enter a review plan. The ordinary negotiation workspace handles full returns.
export function isPlanNegotiation(value: unknown): value is PlanNegotiationInput {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3 ||
      !Object.hasOwn(value, "clause") || !Object.hasOwn(value, "incoming") || !Object.hasOwn(value, "confirmed")) return false
  const input = value as Record<string, unknown>
  return input.confirmed === true && isClauseId(input.clause) && typeof input.incoming === "string" &&
    input.incoming.length <= incomingLimit && !!input.incoming.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(input.incoming)
}
