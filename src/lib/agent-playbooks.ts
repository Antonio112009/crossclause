// SPDX-License-Identifier: AGPL-3.0-only
import { planKinds, type PlanKind, type ReviewPlanRequest } from "./chat-review-plan.ts"
import { attackProfiles } from "./contract-attack.ts"
import type { ChatMessage } from "./document-conversation.ts"

export const playbookPauses = ["none", "each", "issues", "high"] as const
export type PlaybookPause = typeof playbookPauses[number]
export type PlaybookRule = {
  name: string
  mode: "required" | "forbidden"
  phrase: string
  severity: "high" | "medium" | "low"
}
export type PlaybookInput = Pick<ReviewPlanRequest, "role" | "profile" | "goal"> & {
  name: string
  clientId: string | null
  contractType: string
  steps: PlanKind[]
  rules: PlaybookRule[]
  criteria?: string[]
  pause: PlaybookPause
}
export type Playbook = PlaybookInput & { id: string; version: number; updatedAt: string }
export type PlaybookData = { clients: { id: string; name: string }[]; contractType: string; items: Playbook[] }
export type PlaybookCommand = { action: "list" } | { action: "load" | "delete"; id: string; version: number }
  | { action: "save"; id: string; version: number; input: PlaybookInput }
export type PlaybookResult = { status: "ok"; data: PlaybookData }
  | { status: "invalid" | "denied" | "changed" | "unavailable" }

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name))
}
function bounded(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && !!value.trim() && !value.includes("\0")
}

export function validPlaybookInput(value: unknown): value is PlaybookInput {
  const keys = ["name", "clientId", "contractType", "steps", "rules", "pause", "role", "profile", "goal"]
  if (!fields(value, keys) && !fields(value, [...keys, "criteria"])) return false
  if (Object.hasOwn(value, "criteria")) {
    const list = value.criteria
    if (!Array.isArray(list) || list.length < 1 || list.length > 6 ||
      ![...list].every(item => bounded(item, 400)) || new Set(list.map(normalise)).size !== list.length) return false
  }
  const { name, clientId, contractType, steps, rules, pause, role, profile, goal } = value
  return bounded(name, 100) && bounded(goal, 6000) && (contractType === "" || bounded(contractType, 160)) &&
    (clientId === null || (typeof clientId === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(clientId))) &&
    (role === "supplier" || role === "client") && attackProfiles.some(p => p === profile) &&
    playbookPauses.some(p => p === pause) &&
    Array.isArray(steps) && steps.length >= 1 && steps.length <= planKinds.length && new Set(steps).size === steps.length &&
    [...steps].every(kind => planKinds.includes(kind)) && Array.isArray(rules) && rules.length <= 10 &&
    [...rules].every(rule => fields(rule, ["name", "mode", "phrase", "severity"]) &&
      bounded(rule.name, 100) && bounded(rule.phrase, 300) && (rule.mode === "required" || rule.mode === "forbidden") &&
      (rule.severity === "high" || rule.severity === "medium" || rule.severity === "low"))
}

type ClauseText = { label: string; text: string }
const normalise = (text: string) => text.normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ")

// Match a literal phrase in one clause at a time. A number or word fragment
// ("14" in "140", "insured" in "uninsured") must not satisfy a rule.
export function checkPlaybook(rules: PlaybookRule[], clauses: readonly ClauseText[]) {
  if (!rules.length) return []
  const indexed = clauses.map(({ label, text }) => ({ label, text: normalise(text) }))
  return rules.map(rule => {
    const phrase = normalise(rule.phrase)
    const literal = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const start = /^[\p{L}\p{M}\p{N}]/u.test(phrase) ? "(?<![\\p{L}\\p{M}\\p{N}])" : ""
    const end = /[\p{L}\p{M}\p{N}]$/u.test(phrase) ? "(?![\\p{L}\\p{M}\\p{N}])" : ""
    const match = new RegExp(start + literal + end, "u")
    const matches = indexed.filter(clause => match.test(clause.text)).map(clause => clause.label)
    const flagged = rule.mode === "required" ? !matches.length : matches.length > 0
    return { rule, flagged, matches }
  })
}

// A pause is a local control over the next dispatch in the visible plan.
// Never infer a severity from free text or an earlier turn in the chat.
export function pauseAfterStep(mode: PlaybookPause, messages: ChatMessage[], id: string, index: number,
  negotiation?: { severity: string; ourRisk: string }) {
  if (mode === "none") return
  const answer = messages.find(message => message.role === "assistant" &&
    message.plan?.id === id && message.plan.stepIndex === index)
  if (!answer) return { reason: "missing" as const, text: "" }
  if (mode === "each") return { reason: mode, text: answer.text }
  const findings = answer.review?.findings ?? []
  const high = findings.find(item => item.severity === "high")
  if (high || negotiation?.severity === "high") return { reason: "high" as const, text: high?.title ?? negotiation!.ourRisk }
  if (mode === "high") return
  if (findings.length || negotiation || answer.plan?.local?.attention || answer.edits?.length) {
    return { reason: "issues" as const, text: findings[0]?.title ?? negotiation?.ourRisk ?? answer.text }
  }
  if (!answer.plan?.local && !answer.review) return { reason: "ungraded" as const, text: answer.text }
}
