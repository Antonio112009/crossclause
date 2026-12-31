// SPDX-License-Identifier: AGPL-3.0-only
import type { PlaybookInput } from "./agent-playbooks.ts"
import type { PlanCall, PlanKind } from "./chat-review-plan.ts"
import { reasoningDepths, type ReasoningDepth } from "./model-chat.ts"

export type PlaybookRef = { id: string; version: number }
export type IntelligenceRequest = {
  revision: number
  locale: "en-GB" | "ru"
  route: string
  depth: ReasoningDepth
} & (
  | { action: "draft"; description: string }
  | { action: "recommend"; candidates: PlaybookRef[] }
  | { action: "assess"; playbook: PlaybookRef }
)

export type PlaybookEvidence = { clause: string; quote: string }
// Use one-based ordinal references, never database IDs in model requests or responses.
export type Recommendation = { candidate: number; reason: string; evidence: PlaybookEvidence[] }
export type Assessment = {
  criterion: number
  verdict: "supported" | "conflict" | "unclear" | "missing"
  severity: "none" | "low" | "medium" | "high"
  reason: string
  next: string
  evidence: PlaybookEvidence[]
}
export type IntelligenceAnswer =
  | { status: "drafted"; input: PlaybookInput }
  | { status: "recommended"; matches: Recommendation[] }
  | { status: "assessed"; findings: Assessment[] }
export type IntelligenceResult =
  | (PlanCall & { status: "preview"; approval: string })
  | (IntelligenceAnswer & { pence: number })
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable"
      | "uncertain" | "withheld" | "empty" | "invalidAnswer" | "changed"; pence?: number }

export type IntelligenceContext = {
  allowed: PlanKind[]
  clauses: { clause: string; heading: string; text: string }[]
  count: number
  sources: string[]
}

export const candidateLimit = 12
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}
function reference(value: unknown): value is PlaybookRef {
  return record(value) && Object.keys(value).length === 2 &&
    typeof value.id === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.id) &&
    typeof value.version === "number" && Number.isInteger(value.version) && value.version > 0 && value.version < 2_147_483_647
}

export function validIntelligenceRequest(value: unknown): value is IntelligenceRequest {
  if (!record(value) || Object.keys(value).length !== 6 ||
    (value.locale !== "en-GB" && value.locale !== "ru") || !reasoningDepths.some(depth => depth === value.depth) ||
    typeof value.route !== "string" || !value.route.trim() || value.route.length > 256 ||
    typeof value.revision !== "number" || !Number.isInteger(value.revision) ||
    value.revision < 1 || value.revision > 2_147_483_647) return false
  if (value.action === "draft") return typeof value.description === "string" && !!value.description.trim() &&
    value.description.length <= 6000 && !value.description.includes("\0")
  if (value.action === "assess") return reference(value.playbook)
  const group = value.candidates
  return value.action === "recommend" && Array.isArray(group) && group.length > 0 &&
    group.length <= candidateLimit && [...group].every(reference) &&
    new Set(group.map(item => item.id.toLowerCase())).size === group.length
}
