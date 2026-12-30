// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { proposalReplacementLimit } from "../lib/clause-proposals.ts"
import { incomingLimit, type NegotiationBase } from "../lib/negotiation.ts"
import type {
  LedgerResult, PolicyInput, RoundInput, RoundPoint, StoredPoint, StrategyRequest,
} from "../lib/negotiation-history.ts"
import { exact } from "./agent-suggestions.ts"
import type { ContractScope } from "./contracts.ts"
import { authorisedScope, versions } from "./negotiation.ts"
import { validChange, validRevision } from "./negotiation-assessment.ts"
import { appendRound, listRounds, openRound, readLedger, updateRules } from "./negotiation-ledger.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const version = (n: number) => n === 0 || validRevision(n)
const text = (s: string, max: number) => typeof s === "string" && s.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff\p{Bidi_Control}]/u.test(s)
const required = (s: string, max: number) => text(s, max) && !!s && s === s.trim()
const field = (active: boolean, s: string, max: number) => active ? required(s, max) : s === ""

function validPoint(point: RoundPoint) {
  if (!exact(point, ["change", "position", "subject", "reason", "question", "counter", "concession", "agreed"])) return false
  const { change, position, concession, agreed } = point
  if (change?.kind === "same") {
    return exact(change, ["clause", "kind", "incoming", "uncertain"]) && typeof change.clause === "string" &&
      change.uncertain === false && text(agreed, 2000) && !!agreed.trim() && change.incoming === agreed &&
      position === "" && concession === "none" && point.subject === "" &&
      point.reason === "" && point.counter === "" && point.question === ""
  }
  return validChange(change) && text(change.incoming, incomingLimit) &&
    ["", "accept", "decline", "clarify", "counter"].includes(position) &&
    ["none", "us", "them", "both"].includes(concession) &&
    field(!!position && change.clause === null, point.subject, 200) &&
    field(position === "counter" || position === "decline", point.reason, 2000) &&
    field(position === "counter", point.counter, proposalReplacementLimit) &&
    field(position === "clarify", point.question, 2000) &&
    (agreed === "" || required(agreed, 2000))
}

export function validPositions(input: RoundInput | StrategyRequest, limit: number) {
  return validRevision(input.sent) && validRevision(input.revision) && input.sent <= input.revision &&
    version(input.previous) && version(input.policy) && (input.role === "supplier" || input.role === "client") &&
    text(input.reply, 24000) && Array.isArray(input.points) && input.points.length > 0 && input.points.length <= limit &&
    Array.from(input.points).every(validPoint) &&
    input.points.reduce((sum, point) => sum + point.change.incoming.length, 0) <= incomingLimit
}

// The browser may supply comparison results but never the identity, heading
// or original text to which a future agreement will be attributed.
export function resolvePoints(base: NegotiationBase, points: RoundPoint[]) {
  const sent = new Map(base.clauses.map(item => [item.clause, item]))
  const resolved: StoredPoint[] = []
  for (const point of points) {
    const { clause, kind, incoming } = point.change
    const original = clause === null ? undefined : sent.get(clause)
    if (clause !== null) {
      if (!original || (kind === "replace" && incoming === original.text) ||
          (kind === "same" && incoming !== original.text)) return null
      sent.delete(clause)
    }
    resolved.push({ ...point, clauseId: original?.id ?? null, heading: original?.heading ?? "", original: original?.text ?? "" })
  }
  return resolved
}

function validDate(date: string) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return false
  const value = new Date(date)
  return Number.isFinite(value.valueOf()) && value.toISOString().slice(0, 10) === date
}

export async function recordRound(pool: Pool, scope: ContractScope, input: RoundInput): Promise<LedgerResult> {
  if (!authorisedScope(scope)) return { status: "denied" }
  if (!exact(input, ["id", "revision", "sent", "previous", "policy", "label", "party", "date", "role", "points", "reply"]) ||
      typeof input.id !== "string" || !validUuid(input.id) || !required(input.label, 200) || !required(input.party, 200) ||
      !validDate(input.date) || !validPositions(input, 128)) return { status: "invalid" }
  return withOrganisationWrite(pool, scope, async client => {
    const documents = await versions(client, scope, input.sent)
    if (!documents) return { status: "denied" as const }
    const points = resolvePoints(documents.base, input.points)
    if (!points) return { status: "invalid" as const }
    return appendRound(client, scope, { ...input, points })
  })
}

export async function setRedLines(pool: Pool, scope: ContractScope, input: PolicyInput): Promise<LedgerResult> {
  if (!authorisedScope(scope)) return { status: "denied" }
  if (!exact(input, ["id", "policy", "rules"]) || typeof input.id !== "string" || !validUuid(input.id) ||
      !version(input.policy) || !Array.isArray(input.rules) || input.rules.length > 12) return { status: "invalid" }
  const seen = new Set<string>()
  for (const rule of input.rules) {
    if (!exact(rule, ["kind", "value"]) || !["payment", "protect", "avoid", "custom"].includes(rule.kind) ||
        !required(rule.value, 500)) return { status: "invalid" }
    const key = rule.kind === "payment" ? "payment" : rule.kind + ":" + rule.value
    if (seen.has(key) || (rule.kind === "payment" && (!/^[1-9]\d{0,3}$/.test(rule.value) || Number(rule.value) > 3650))) {
      return { status: "invalid" }
    }
    seen.add(key)
  }
  return withOrganisationWrite(pool, scope, client => updateRules(client, scope, input))
}

export async function readHistory(pool: Pool, scope: ContractScope) {
  if (!authorisedScope(scope)) return null
  return withOrganisationRead(pool, scope, client => readLedger(client, scope))
}

export async function historyList(pool: Pool, scope: ContractScope, before?: number) {
  if (!authorisedScope(scope) || (before !== undefined && !validRevision(before))) return null
  return withOrganisationRead(pool, scope, client => listRounds(client, scope, before))
}

export async function historyOpen(pool: Pool, scope: ContractScope, number: number) {
  if (!authorisedScope(scope) || !validRevision(number)) return null
  return withOrganisationRead(pool, scope, client => openRound(client, scope, number))
}
