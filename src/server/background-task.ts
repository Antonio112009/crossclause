// SPDX-License-Identifier: AGPL-3.0-only
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto"
import type { Pool } from "pg"
import type { BackgroundCommand, BackgroundResult, BackgroundSubmission } from "../lib/background-task.ts"
import type { Conversation } from "../lib/document-conversation.ts"
import { runAgentTask } from "./agent-task.ts"
import { lockApproval, type StepLease } from "./background-admission.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { runChatReviewPlan } from "./chat-review-plan.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type Work = { scope: ContractScope; submission: BackgroundSubmission; factorConfirmed: boolean; id: string }
type Claim = { payload: Buffer; lease: string; position_index: number }
const uuid = (v: unknown) => typeof v === "string" && validUuid(v)

// Preserve the original key order of signed nested inputs (JSONB would not).
// The queue contains no session cookie, model credential or full preview.
function key(secret: string) {
  return Buffer.from(hkdfSync("sha256", secret, "", "crossclause/background-task/v1", 32))
}

function seal(secret: string, work: Work) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(secret), nonce)
  return Buffer.concat([nonce, cipher.update(JSON.stringify(work), "utf8"), cipher.final(), cipher.getAuthTag()])
}

function open(secret: string, payload: Buffer): Work {
  const cipher = createDecipheriv("aes-256-gcm", key(secret), payload.subarray(0, 12))
  cipher.setAuthTag(payload.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(payload.subarray(12, -16)), cipher.final()]).toString("utf8"))
}

async function check(pool: Pool, scope: ContractScope, secret: string, submission: BackgroundSubmission,
  execution: StepLease | "validate") {
  const { request, approval, snapshot } = submission
  if ("steps" in request) {
    if (!Array.isArray(request.steps) || request.steps.includes("simulation") || request.steps.includes("negotiation")) {
      return { status: "invalid" } as const
    }
    const index = execution === "validate" ? 0 : execution.index
    return runChatReviewPlan(pool, scope, secret, request, { approval, index, snapshot }, execution)
  }
  if (snapshot !== undefined || request.action === "apply") return { status: "invalid" } as const
  return runAgentTask(pool, scope, secret, request, approval, execution)
}

export async function enqueueBackgroundTask(pool: Pool, scope: ContractScope, secret: string,
  factorConfirmed: boolean, submission: BackgroundSubmission): Promise<BackgroundResult> {
  if (!documentConversationsEnabled() || !secret || ![scope.actorId, scope.organisationId, scope.projectId, scope.contractId].every(uuid)) {
    return { status: "denied" }
  }
  if (!submission || typeof submission !== "object" || Array.isArray(submission) ||
      Object.keys(submission).some(k => !["request", "approval", "snapshot"].includes(k)) ||
      !submission.request || typeof submission.request !== "object" || typeof submission.approval !== "string" ||
      !submission.approval || typeof factorConfirmed !== "boolean") return { status: "invalid" }
  const preview = await check(pool, scope, secret, submission, "validate")
  if (preview.status !== "preview") {
    const status = preview.status
    return { status: status === "budget" || status === "expired" || status === "duplicate" ||
      status === "denied" || status === "stale" ? status : "invalid" }
  }
  const { request } = submission
  const parts = preview.approval.split(".")
  const plan = "steps" in request
  const id = plan ? parts[1] : parts[0]
  const ids = plan ? parts.slice(2, -1) : [id]
  const sealed = seal(secret, { scope, submission, factorConfirmed, id })
  if (sealed.length > 524288) return { status: "invalid" }
  return withOrganisationWrite(pool, scope, async client => {
    await lockApproval(client, id)
    const context = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, request.conversation]
    const ready = await client.query(`
      SELECT FROM crossclause.contract c JOIN crossclause.document_conversation d
        USING (organisation_id, project_id, contract_id)
      JOIN crossclause.organisation o ON o.organisation_id = c.organisation_id
      WHERE (d.organisation_id, d.project_id, d.contract_id, d.actor_id, d.conversation_id) = ($1,$2,$3,$4,$5)
        AND crossclause.can_edit_project($1,$2) AND c.head_revision = $6 AND ($7 OR NOT o.two_factor_required)
      FOR SHARE OF c
    `, [...context, request.revision, factorConfirmed])
    if (!ready.rowCount) return { status: "denied" } as const
    const exists = await client.query(`
      SELECT FROM crossclause.document_conversation_turn
      WHERE (organisation_id, project_id, contract_id, actor_id, conversation_id) = ($1,$2,$3,$4,$5)
        AND request_id = $6
      UNION ALL SELECT FROM crossclause.my_contract_calls() WHERE request_id = $6
    `, [...context, ids[0]])
    if (exists.rowCount) return { status: "duplicate" } as const
    if (Date.parse(preview.expires) <= Date.now()) return { status: "expired" } as const
    const inserted = await client.query(`
      INSERT INTO crossclause.background_task
        (job_id, organisation_id, project_id, contract_id, conversation_id, revision, kind,
         steps, request_ids, max_pence, expires_at, sealed)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING
    `, [id, scope.organisationId, scope.projectId, scope.contractId, request.conversation, request.revision,
      plan ? "plan" : request.action, plan ? request.steps : [], ids, preview.maxPence, preview.expires, sealed])
    return inserted.rowCount ? { status: "queued", id } as const : { status: "duplicate" } as const
  })
}

export async function changeBackgroundTask(pool: Pool, scope: OrganisationScope, id: string, action: BackgroundCommand) {
  if (!documentConversationsEnabled() || ![id, scope.actorId, scope.organisationId].every(uuid) ||
      !["pause", "resume", "cancel"].includes(action)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const changed = await client.query(`
      UPDATE crossclause.background_task AS j SET updated_at = clock_timestamp(),
        state = CASE
          WHEN $2 = 'resume' THEN 'queued'
          WHEN $2 = 'pause' THEN CASE WHEN state = 'running' THEN 'pausing' ELSE 'paused' END
          WHEN state IN ('running','pausing') THEN 'cancelling' ELSE 'cancelled' END,
        sealed = CASE WHEN $2 = 'cancel' AND state IN ('queued','paused') THEN NULL ELSE sealed END,
        ticket = CASE WHEN state IN ('running','pausing') THEN ticket END,
        claimed_at = CASE WHEN state IN ('running','pausing') THEN claimed_at END,
        notice_at = CASE WHEN attention AND state = 'queued' THEN coalesce(notice_at, clock_timestamp()) ELSE notice_at END
      WHERE job_id = $1 AND (
        ($2 = 'pause' AND state IN ('queued','running')) OR
        ($2 = 'cancel' AND state IN ('queued','running','pausing','paused')) OR
        ($2 = 'resume' AND state = 'paused' AND expires_at > clock_timestamp() AND EXISTS (
          SELECT FROM crossclause.contract c WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
            = (j.organisation_id, j.project_id, j.contract_id, j.revision)
        )))
    `, [id, action])
    return changed.rowCount === 1
  })
}

function needsDecision(conversation: Conversation, id: string) {
  const answer = conversation.messages.find(m => m.id === id + "-answer")
  return !!(answer?.edits?.some(e => e.status === "pending") || answer?.review?.findings.some(f =>
    f.edits.some(e => e.status === "pending") || (!f.edits.length && f.question)))
}

function stopReason(status: string) {
  if (status === "denied" || status === "stale" || status === "expired" || status === "budget") return status
  return ["uncertain", "withheld", "duplicate", "order"].includes(status) ? "interrupted" : "failed"
}

// One worker turn advances at most one approved check. Results live in the
// ordinary private conversation, and reservations remain the sole cost ledger.
export async function processBackgroundStep(pool: Pool, secret: string) {
  if (!secret || !documentConversationsEnabled()) return false
  const { rows: [claim] } = await pool.query<Claim>("SELECT * FROM crossclause.claim_background_task()")
  if (!claim) return false
  try {
    const { id, scope, submission, factorConfirmed } = open(secret, claim.payload)
    const lease = { ticket: claim.lease, index: claim.position_index, factorConfirmed }
    const outcome = await check(pool, scope, secret, submission, lease)
    const success = outcome.status === "completed" || outcome.status === "answered"
    const ids = "steps" in submission.request ? submission.approval.split(".").slice(2, -1) : [id]
    // Earlier suggestions may have been decided while the next check ran.
    const decision = success && ids.slice(0, lease.index + 1).some(turn => needsDecision(outcome.conversation, turn))
    const newDecision = success && needsDecision(outcome.conversation, ids[lease.index])
    const settled = await withOrganisationWrite(pool, scope, async client => {
      const { rows: [job] } = await client.query<{ state: string; total: number; attention: boolean }>(`
        SELECT state, cardinality(request_ids) AS total, attention FROM crossclause.background_task
        WHERE job_id = $1 AND ticket = $2 AND done = $3 FOR UPDATE
      `, [id, lease.ticket, lease.index])
      if (!job) return false
      const done = lease.index + Number(success)
      const state = !success ? "stopped" : job.state === "cancelling" ? "cancelled" :
        done === job.total ? "completed" : job.state === "pausing" ? "paused" : "queued"
      const terminal = state !== "queued" && state !== "paused"
      const notify = state === "stopped" || newDecision || (state === "completed" && !decision)
      await client.query(`
        UPDATE crossclause.background_task SET state = $2, done = $3, updated_at = clock_timestamp(),
          ticket = NULL, claimed_at = NULL, reason = $4, attention = $5,
          sealed = CASE WHEN $6 THEN NULL ELSE sealed END,
          notice_at = CASE WHEN $7 THEN clock_timestamp() ELSE notice_at END,
          read_at = CASE WHEN $7 THEN NULL ELSE read_at END
        WHERE job_id = $1
      `, [id, state, done, success ? null : stopReason(outcome.status), success ? decision : job.attention, terminal, notify])
      return true
    })
    if (settled) return true
  } catch {
    // A lost response is ambiguous. Never log the request or rerun it.
  }
  await pool.query("SELECT crossclause.stop_background_ticket($1)", [claim.lease])
  return true
}
