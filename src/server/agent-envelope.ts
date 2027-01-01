// SPDX-License-Identifier: AGPL-3.0-only
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto"

type Purpose = "background-task" | "agent-schedule" | "schedule-decision" | "agent-playbook"
  | "playbook-watch" | "playbook-watch-result" | "playbook-automation"
  | "playbook-assessment" | "playbook-pending"

// Preserve the original key order of signed nested inputs (JSONB would not).
// Separate keys keep reusable instructions, one-off decisions and queue entries distinct.
function key(secret: string, purpose: Purpose) {
  return Buffer.from(hkdfSync("sha256", secret, "", "crossclause/" + purpose + "/v1", 32))
}

export function sealEnvelope(secret: string, purpose: Purpose, work: object) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(secret, purpose), nonce)
  return Buffer.concat([nonce, cipher.update(JSON.stringify(work), "utf8"), cipher.final(), cipher.getAuthTag()])
}

export function openEnvelope<T>(secret: string, purpose: Purpose, payload: Buffer): T {
  const cipher = createDecipheriv("aes-256-gcm", key(secret, purpose), payload.subarray(0, 12))
  cipher.setAuthTag(payload.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(payload.subarray(12, -16)), cipher.final()]).toString("utf8"))
}
