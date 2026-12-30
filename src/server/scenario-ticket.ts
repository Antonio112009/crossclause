// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, timingSafeEqual } from "node:crypto"
import type { AgentEdit } from "../lib/agent-edits.ts"
import type { SemanticRequest } from "../lib/semantic-scenario.ts"
import type { ContractScope } from "./contracts.ts"

// A private, short-lived review stays in the open editor. The signature binds
// the entire server-anchored batch without storing a copy of the assessment.
export type ScenarioBatch = {
  batch: string
  request: SemanticRequest
  model: string
  edits: AgentEdit[]
  created: string
  version: number
  replayApproval?: string
}

function signature(secret: string, scope: ContractScope, payload: string) {
  return createHmac("sha256", secret).update(JSON.stringify([
    "scenario-proposal-v1", scope.organisationId, scope.projectId, scope.contractId, scope.actorId, payload,
  ])).digest("base64url")
}

export function issueScenarioTicket(secret: string, scope: ContractScope, batch: ScenarioBatch) {
  const payload = Buffer.from(JSON.stringify({ ...batch, issued: Date.now() })).toString("base64url")
  return payload + "." + signature(secret, scope, payload)
}

export function readScenarioTicket(secret: string, scope: ContractScope, ticket: string): ScenarioBatch | "expired" | null {
  if (!secret || typeof ticket !== "string" || ticket.length > 524288) return null
  const [payload, proof, ...extra] = ticket.split(".")
  if (!payload || extra.length || !/^[\w-]{43}$/.test(proof ?? "") ||
      !timingSafeEqual(Buffer.from(signature(secret, scope, payload)), Buffer.from(proof))) return null
  const batch: ScenarioBatch & { issued: number } = JSON.parse(Buffer.from(payload, "base64url").toString())
  const age = Date.now() - batch.issued
  return age < 0 || age > 30 * 60_000 ? "expired" : batch
}
