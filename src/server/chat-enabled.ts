// SPDX-License-Identifier: AGPL-3.0-only
import type { AiPolicy } from "../lib/ai-policy.ts"

export function simulationEnabled(policy: AiPolicy) {
  return documentConversationsEnabled() && process.env.CROSSCLAUSE_DISPUTE_SIMULATION === "1" &&
    policy.enabled && policy.purposes.includes("review") && policy.fields.includes("question") &&
    policy.fields.includes("document") && policy.fields.includes("history")
}

export function documentConversationsEnabled() {
  return process.env.CROSSCLAUSE_LOCAL_CHAT === "1"
}
