// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, timingSafeEqual } from "node:crypto"
import type { ContractScope } from "./contracts.ts"

// Kept only in the editor. A ticket authenticates the server's offer, never
// replaces a live authorisation check and must not be logged or put in a URL.
export function reviewTickets<T extends object>(purpose: string) {
  function signature(secret: string, scope: ContractScope, payload: string) {
    return createHmac("sha256", secret).update(JSON.stringify([
      purpose, scope.organisationId, scope.projectId, scope.contractId, scope.actorId, payload,
    ])).digest("base64url")
  }
  function issue(secret: string, scope: ContractScope, value: T) {
    const payload = Buffer.from(JSON.stringify({ ...value, issued: Date.now() })).toString("base64url")
    return payload + "." + signature(secret, scope, payload)
  }
  function read(secret: string, scope: ContractScope, ticket: string): T | "expired" | null {
    if (!secret || typeof ticket !== "string" || ticket.length > 524288) return null
    const [payload, proof, ...extra] = ticket.split(".")
    if (!payload || extra.length || !/^[\w-]{43}$/.test(proof ?? "") ||
        !timingSafeEqual(Buffer.from(signature(secret, scope, payload)), Buffer.from(proof))) return null
    const value: T & { issued: number } = JSON.parse(Buffer.from(payload, "base64url").toString())
    const age = Date.now() - value.issued
    return age < 0 || age > 30 * 60_000 ? "expired" : value
  }
  return { issue, read }
}
