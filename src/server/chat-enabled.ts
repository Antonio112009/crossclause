// SPDX-License-Identifier: AGPL-3.0-only
import type { AiPolicy } from "../lib/ai-policy.ts"

export function semanticReviewEnabled(policy: AiPolicy) {
  return documentConversationsEnabled() && process.env.CROSSCLAUSE_SEMANTIC_REVIEW === "1" &&
    policy.enabled && policy.purposes.includes("review") && policy.fields.includes("question") && policy.fields.includes("document")
}

export function memoryExtractionEnabled(policy: AiPolicy) {
  return documentConversationsEnabled() && process.env.CROSSCLAUSE_SEMANTIC_REVIEW === "1" &&
    policy.enabled && policy.purposes.includes("review") && policy.fields.includes("question") && policy.fields.includes("deal")
}

export function experienceGeneratorEnabled(policy: AiPolicy) {
  return documentConversationsEnabled() && process.env.CROSSCLAUSE_EXPERIENCE_GENERATOR === "1" &&
    policy.enabled && policy.purposes.includes("review") && policy.purposes.includes("drafting") &&
    policy.fields.includes("question")
}

export function simulationEnabled(policy: AiPolicy) {
  return documentConversationsEnabled() && process.env.CROSSCLAUSE_DISPUTE_SIMULATION === "1" &&
    policy.enabled && policy.purposes.includes("review") && policy.fields.includes("question") &&
    policy.fields.includes("document") && policy.fields.includes("history")
}

export function documentConversationsEnabled() {
  return process.env.CROSSCLAUSE_LOCAL_CHAT === "1"
}
