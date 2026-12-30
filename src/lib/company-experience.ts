// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export const experienceTopics = ["rework", "payment", "acceptance", "termination", "handover", "delay"] as const
export type ExperienceTopic = typeof experienceTopics[number]
export const safeguards = ["charge", "approval", "deadline", "notice", "settlement", "extension"] as const
export type Safeguard = typeof safeguards[number]
export const recommendedSafeguards: Record<ExperienceTopic, Safeguard[]> = {
  rework: ["charge", "approval"],
  payment: ["deadline"],
  acceptance: ["deadline", "notice"],
  termination: ["notice", "settlement"],
  handover: ["settlement"],
  delay: ["extension", "notice"],
}

export type ExperienceSpec = {
  topic: ExperienceTopic
  safeguards: Safeguard[]
  scope: "all" | "relevant"
}
export type ExperienceRule = ExperienceSpec & {
  id: string
  version: number
  state: "proposed" | "active" | "paused" | "withdrawn"
}
export type ExperienceOutcome = {
  status: "missing" | "conflict" | "matched" | "outside" | "failed"
  missing: Safeguard[]
  clauses: { id: ClauseId; label: string }[]
}
export type ExperienceFinding = ExperienceOutcome & { rule: ExperienceRule; revision: number }
export type ExperienceCommand =
  | { action: "read"; revision: number }
  | { action: "propose" | "activate"; id: string; version: number; spec: ExperienceSpec }
  | { action: "pause" | "withdraw"; id: string; version: number }
export type ExperienceResponse =
  | { status: "ready"; owner: boolean; rules: ExperienceRule[]; findings: ExperienceFinding[]; revision: number }
  | { status: "denied" | "invalid" | "conflict" | "unavailable" }
export type ManageExperience = (command: ExperienceCommand) => Promise<ExperienceResponse>
export type CompanyExperienceProps = {
  manage: ManageExperience
  initial?: Extract<ExperienceResponse, { status: "ready" }>
  visible: boolean
  revision: number
  unsaved: boolean
  href: string
  organisationName: string
  onNotice?: (notice?: { count: number; label: string }) => void
}

// Classify the note in the editor. No captures or fragments become part of the proposal.
const incidents: Record<ExperienceTopic, RegExp> = {
  rework: /\b(?:rework|revisions?|changes? (?:in|to) scope|scope creep|extra (?:work|rounds?|changes?)|additional work)\b|доработ|передел|прав(?:ок|к)|дополнительн\p{L}* работ/u,
  acceptance: /\b(?:acceptance|sign[- ]off|reject(?:ed|ion)|refused to accept)\b|при[её]мк|не принял|отказ\p{L}* принима/u,
  termination: /\b(?:terminat\w*|cancell?ed|cancellation|early exit)\b|расторг|расторжен|отменил|прекратил/u,
  handover: /\b(?:handover|hand over|ownership|source code|copyright|intellectual property)\b|передач|переда(?:л|ть)|исходник|авторск/u,
  delay: /\b(?:delays?|delayed|missed (?:a |the )?deadline|late delivery)\b|задерж|сорва|просроч\p{L}* постав/u,
  payment: /\b(?:invoices?|payment|unpaid|pay|paid|overdue)\b|плат[её]ж|платил|оплат|не заплат|сч[её]т/u,
}
export function suggestExperience(note: string): ExperienceSpec | null {
  const text = note.toLowerCase()
  const topic = experienceTopics.find(key => key !== "payment" && incidents[key].test(text)) ??
    (incidents.payment.test(text) ? "payment" : null)
  return topic && { topic, safeguards: [...recommendedSafeguards[topic]], scope: "all" }
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function counter(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= 2_147_483_647
}

function parseSpec(value: unknown): ExperienceSpec | null {
  if (!fields(value, ["topic", "scope", "safeguards"])) return null
  const topic = experienceTopics.find(item => item === value.topic)
  const { scope, safeguards: selected } = value
  if (!topic || (scope !== "all" && scope !== "relevant") || !Array.isArray(selected) ||
    !selected.length || selected.length > safeguards.length) return null
  const chosen = safeguards.filter(name => selected.includes(name))
  if (chosen.length !== selected.length) return null
  return { topic, scope, safeguards: chosen }
}

export function parseExperienceCommand(value: unknown): ExperienceCommand | null {
  if (fields(value, ["action", "revision"]) && value.action === "read" && counter(value.revision, 1)) {
    return { action: "read", revision: value.revision }
  }
  const keys = ["action", "id", "version"]
  if (!fields(value, keys) && !fields(value, [...keys, "spec"])) return null
  const { id, version, action } = value
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !counter(version, 0)) return null
  if (action === "pause" || action === "withdraw") {
    return version > 0 && !Object.hasOwn(value, "spec") ? { action, id, version } : null
  }
  if (action !== "activate" && !(action === "propose" && version === 0)) return null
  const spec = parseSpec(value.spec)
  return spec && { action, id, version, spec }
}
