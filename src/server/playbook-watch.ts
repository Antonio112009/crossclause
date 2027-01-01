// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { watchRuns, type AssessRequest, type PlaybookWatch, type WatchCommand, type WatchResult } from "../lib/playbook-enforcement.ts"
import { validIntelligenceRequest, type PlaybookRef } from "../lib/playbook-intelligence.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { modelConnection } from "./model-catalogue.ts"
import { conversionRate } from "./openai.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { intelligenceInstructions } from "./playbook-evidence.ts"
import { runPlaybookIntelligence } from "./playbook-intelligence.ts"
import { reviewTickets } from "./review-ticket.ts"

type Settings = Extract<WatchCommand, { action: "preview" }>
type Offer = Settings & { pin: string; expires: number }
type Grant = Offer & { id: string; scope: ContractScope; factorConfirmed: boolean }
type Receipt = { id: string; last: NonNullable<PlaybookWatch["last"]> }
type Lease = { payload: Buffer; lease: string; revision: number }
const tickets = reviewTickets<Offer>("playbook-watch-v1")
const denied = { status: "denied" } as const
const changed = { status: "changed" } as const
const invalid = { status: "invalid" } as const
const validVersion = (value: number) => Number.isInteger(value) && value >= 0 && value < 2_147_483_647
const ids = (scope: ContractScope) => [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
const where = "(organisation_id, project_id, contract_id, actor_id) = ($1,$2,$3,$4)"
const clear = "due_at = NULL, next_revision = NULL, ticket = NULL, claimed_at = NULL, claimed_revision = NULL"

// A confirmed recheck and the after-save monitor must never bill the same
// author twice for applying this playbook to the same successor revision.
export async function suppressPlaybookWatch(client: PoolClient, scope: ContractScope, playbook: PlaybookRef, revision: number) {
  await client.query(`
    DELETE FROM crossclause.playbook_queue
    WHERE ${where} AND playbook_id = $5 AND revision = $6
  `, [...ids(scope), playbook.id, revision])
  await client.query(`
    UPDATE crossclause.playbook_watch SET due_at = NULL, next_revision = NULL, outcome = 'skipped'
    WHERE ${where} AND enabled AND playbook_id = $5 AND playbook_version = $6 AND next_revision = $7
  `, [...ids(scope), playbook.id, playbook.version, revision])
}

// Pin all non-wording inputs to the sample the author saw. In particular,
// a changed client association, tariff or endpoint needs another grant.
async function basis(client: PoolClient, scope: ContractScope, secret: string, factorConfirmed: boolean,
  request: AssessRequest, lock: boolean) {
  const model = modelConnection(request.route)
  const rate = conversionRate()
  if (!model || rate === null) return
  const { rows: [row] } = await client.query<{ created: string; policy: number }>(`
    SELECT extract(epoch FROM c.created_at)::text AS created, p.version AS policy
    FROM crossclause.contract c JOIN crossclause.organisation o USING (organisation_id)
    CROSS JOIN crossclause.project_ai_policy($1,$2) p
    WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision) = ($1,$2,$3,$4)
      AND ($5 OR NOT o.two_factor_required) AND crossclause.can_edit_project($1,$2)
    ${lock ? "FOR SHARE OF c" : ""}
  `, [scope.organisationId, scope.projectId, scope.contractId, request.revision, factorConfirmed])
  if (!row) return
  const books = await selectedPlaybooks(client, scope, secret, [request.playbook], lock)
  if (!books) return
  const { clientId } = books[0]
  let association
  if (clientId) {
    const { rows: [link] } = await client.query(`
      SELECT association_id FROM crossclause.project_client WHERE (organisation_id, project_id, client_id) = ($1,$2,$3)
    `, [scope.organisationId, scope.projectId, clientId])
    if (!link) return
    association = link.association_id
  }
  const pin = createHmac("sha256", secret).update(JSON.stringify([
    "playbook-watch-basis-v1", row.created, row.policy, association, model, rate, intelligenceInstructions("assess", request.locale),
  ])).digest("base64url")
  return { clientId, pin }
}

async function inspect(client: PoolClient, scope: ContractScope, secret: string, factorConfirmed: boolean): Promise<WatchResult> {
  const { rows: [row] } = await client.query(`
    SELECT w.* FROM crossclause.contract c JOIN crossclause.organisation o USING (organisation_id)
    LEFT JOIN crossclause.playbook_watch w ON (w.organisation_id, w.project_id, w.contract_id, w.actor_id) = ($1,$2,$3,$4)
    WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1,$2,$3)
      AND ($5 OR NOT o.two_factor_required) AND crossclause.can_edit_project($1,$2)
  `, [...ids(scope), factorConfirmed])
  if (!row) return denied
  if (!row.version) return { status: "ok", watch: null }
  const watch: PlaybookWatch = {
    version: row.version, enabled: row.enabled, playbook: { id: row.playbook_id, version: row.playbook_version },
    runs: row.runs, runPence: row.run_pence, remaining: row.remaining, due: row.due_at?.toISOString() ?? null,
    charge: row.charge, state: row.ticket ? "running" : row.due_at ? "pending" : row.outcome, last: null,
  }
  if (row.result) {
    try {
      const grant = openEnvelope<Grant>(secret, "playbook-watch", row.sealed)
      const receipt = openEnvelope<Receipt>(secret, "playbook-watch-result", row.result)
      if (ids(grant.scope).every((id, i) => id.toLowerCase() === ids(scope)[i].toLowerCase()) &&
          grant.request.playbook.id.toLowerCase() === row.playbook_id && grant.request.playbook.version === row.playbook_version &&
          receipt.id === grant.id && receipt.last.revision === row.last_revision &&
          await selectedPlaybooks(client, scope, secret, [watch.playbook], false)) watch.last = receipt.last
      else watch.state = "withheld"
    } catch {
      // Even after key retirement the owner must be able to stop monitoring.
      watch.state = "unavailable"
    }
  }
  return { status: "ok", watch }
}

async function preview(pool: Pool, scope: ContractScope, secret: string, factorConfirmed: boolean,
  command: Settings): Promise<WatchResult> {
  const { request, version, runs, runPence } = command
  if (!exact(command, ["action", "request", "version", "runs", "runPence"]) || !validVersion(version) ||
      !watchRuns.some(n => runs === n) || !Number.isInteger(runPence) || runPence < 0 || runPence > 100_000_000 ||
      !validIntelligenceRequest(request) || request.action !== "assess") return invalid
  const snapshot = await withOrganisationRead(pool, scope, async client => {
    const { rows: [row] } = await client.query(`SELECT version FROM crossclause.playbook_watch WHERE ${where}`, ids(scope))
    if ((row?.version ?? 0) !== version) return
    return basis(client, scope, secret, factorConfirmed, request, false)
  }, "snapshot")
  if (!snapshot) return changed
  const sample = await runPlaybookIntelligence(pool, scope, secret, request)
  if (sample.status !== "preview") return "pence" in sample ? changed : { status: sample.status }
  const { provider, model, origin, depth, retentionDays, bytes, input, instructions, maxPence } = sample
  // A price over the proposed ceiling is informative only. The author must
  // raise the limit and get a fresh offer before activation is possible.
  const ticket = maxPence <= runPence
    ? tickets.issue(secret, scope, { ...command, pin: snapshot.pin, expires: Date.now() + 300_000 }) : ""
  return { status: "preview", ticket, quote: { provider, model, origin, depth, retentionDays, bytes, input, instructions, maxPence } }
}

export async function managePlaybookWatch(pool: Pool, scope: ContractScope, secret: string, factorConfirmed: boolean,
  command: WatchCommand): Promise<WatchResult> {
  if (!secret || typeof factorConfirmed !== "boolean" || !scope ||
      !ids(scope).every(id => typeof id === "string" && validUuid(id))) return denied
  if (!command || typeof command !== "object") return invalid
  if (command.action === "read" && exact(command, ["action"])) {
    return withOrganisationRead(pool, scope, client => inspect(client, scope, secret, factorConfirmed), "snapshot")
  }
  if (command.action === "disable" && exact(command, ["action", "version"]) && validVersion(command.version)) {
    return withOrganisationWrite(pool, scope, async client => {
      const result = await client.query(`
        UPDATE crossclause.playbook_watch SET enabled = false, version = version + 1, outcome = 'disabled', ${clear}
        WHERE ${where} AND version = $5 AND enabled
      `, [...ids(scope), command.version])
      return result.rowCount ? inspect(client, scope, secret, factorConfirmed) : changed
    })
  }
  if (!documentConversationsEnabled()) return denied
  if (command.action === "preview") return preview(pool, scope, secret, factorConfirmed, command)
  if (command.action !== "enable" || !exact(command, ["action", "ticket"])) return invalid
  const offer = tickets.read(secret, scope, command.ticket)
  if (!offer) return invalid
  if (offer === "expired" || offer.expires <= Date.now()) return { status: "expired" }
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [scope.organisationId])
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('schedule-access:' || $1::uuid::text, 0))",
      [scope.organisationId])
    const now = await basis(client, scope, secret, factorConfirmed, offer.request, true)
    if (!now || now.pin !== offer.pin) return changed
    const { request: { playbook }, runs, runPence, version } = offer
    const grant: Grant = { ...offer, id: randomUUID(), scope, factorConfirmed, version: version + 1 }
    const values = [playbook.id, playbook.version, now.clientId, sealEnvelope(secret, "playbook-watch", grant), runs, runPence]
    if (offer.expires <= Date.now()) return { status: "expired" } as const
    const result = version === 0
      ? await client.query(`
          INSERT INTO crossclause.playbook_watch (organisation_id, project_id, contract_id, playbook_id, playbook_version,
            client_id, version, sealed, runs, remaining, run_pence)
          VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8,$8,$9)
          ON CONFLICT DO NOTHING
        `, [scope.organisationId, scope.projectId, scope.contractId, ...values])
      : await client.query(`
          UPDATE crossclause.playbook_watch SET playbook_id = $5, playbook_version = $6, client_id = $7,
            version = version + 1, sealed = $8, runs = $9, remaining = $9, run_pence = $10, enabled = true,
            ${clear}, outcome = 'waiting', charge = NULL, result = NULL, last_revision = NULL
          WHERE ${where} AND version = $11
        `, [...ids(scope), ...values, version])
    return result.rowCount ? inspect(client, scope, secret, factorConfirmed) : changed
  })
}

type Completed = { state: PlaybookWatch["state"]; charge?: number; result?: Buffer }

// Keep the grant locked only through metered admission. A conflicting save
// invalidates the old revision, without allowing a second worker to race it.
async function assess(pool: Pool, secret: string, claim: Lease, grant: Grant): Promise<Completed> {
  const { scope, factorConfirmed, runPence, version } = grant
  const request = { ...grant.request, revision: claim.revision }
  const sample = await runPlaybookIntelligence(pool, scope, secret, request)
  if (sample.status !== "preview") return { state: sample.status === "budget" ? "budget" : "changed" }
  if (sample.maxPence > runPence) return { state: "budget" }

  const answer = await runPlaybookIntelligence(pool, scope, secret, request, sample.approval, {
    alert: true,
    async current(client, lock) {
      const now = await basis(client, scope, secret, factorConfirmed, request, false)
      if (!now || now.pin !== grant.pin) return false
      const result = await client.query(`
        SELECT FROM crossclause.playbook_watch
        WHERE ${where} AND ticket = $5 AND claimed_revision = $6 AND enabled AND version = $7
          AND sealed = $8 AND remaining BETWEEN 1 AND $9 AND run_pence = $10
        ${lock ? "FOR UPDATE" : ""}
      `, [...ids(scope), claim.lease, claim.revision, version, claim.payload, grant.runs, runPence])
      return result.rowCount === 1
    },
  })
  if (answer.status === "assessed") {
    const last = { revision: claim.revision, findings: answer.findings, pence: answer.pence }
    return { state: "completed", charge: last.pence,
      result: sealEnvelope(secret, "playbook-watch-result", { id: grant.id, last } satisfies Receipt) }
  }
  const { status } = answer
  const state = status === "budget" || status === "uncertain" || status === "withheld" ||
    status === "invalidAnswer" || status === "unavailable" ? status : "changed"
  return { state, charge: "pence" in answer ? answer.pence : undefined }
}

async function finish(pool: Pool, claim: Lease, grant: Grant, attempt: Completed) {
  const { scope } = grant
  return withOrganisationWrite(pool, scope, async client => {
    const { rows: [row] } = await client.query(`
      SELECT c.head_revision, w.remaining
      FROM crossclause.contract c JOIN crossclause.playbook_watch w USING (organisation_id, project_id, contract_id)
      WHERE (w.organisation_id, w.project_id, w.contract_id, w.actor_id) = ($1,$2,$3,$4)
        AND w.ticket = $5 AND w.enabled AND w.sealed = $6 FOR SHARE OF c
    `, [...ids(scope), claim.lease, claim.payload])
    if (!row) return false
    const superseded = row.head_revision !== claim.revision
    const success = attempt.state === "completed"
    const skipped = superseded && (success || attempt.state === "changed" || attempt.state === "withheld")
    // The lease excludes other admissions. Count even a zero-cost or
    // inconclusive dispatch, but not a refused monthly budget reservation.
    const spent = attempt.charge !== undefined || attempt.state === "uncertain"
    const remaining = row.remaining - (spent ? 1 : 0)
    const enabled = remaining > 0 && (success || skipped)
    const state = (success || skipped) && !remaining ? "exhausted" : skipped ? "skipped" : attempt.state
    const result = superseded ? null : attempt.result
    const update = await client.query(`
      UPDATE crossclause.playbook_watch SET outcome = $6, enabled = $7, charge = $8, remaining = $11,
        ticket = NULL, claimed_at = NULL, claimed_revision = NULL,
        next_revision = CASE WHEN $7 THEN next_revision END, due_at = CASE WHEN $7 THEN due_at END,
        last_revision = CASE WHEN $9::bytea IS NULL THEN last_revision ELSE $10 END, result = coalesce($9, result)
      WHERE ${where} AND ticket = $5
    `, [...ids(scope), claim.lease, state, enabled, attempt.charge, result, claim.revision, remaining])
    return update.rowCount === 1
  })
}

export async function processPlaybookWatch(pool: Pool, secret: string) {
  if (!secret || !documentConversationsEnabled()) return false
  const { rows: [claim] } = await pool.query<Lease>("SELECT * FROM crossclause.claim_playbook_watch()")
  if (!claim) return false
  try {
    const grant = openEnvelope<Grant>(secret, "playbook-watch", claim.payload)
    if (claim.revision > grant.request.revision) {
      const attempt = await assess(pool, secret, claim, grant)
      if (await finish(pool, claim, grant, attempt)) return true
    }
  } catch {
    // A lost context, damaged envelope or interrupted settlement must never
    // cause the same occurrence to be retried.
  }
  await pool.query("SELECT crossclause.stop_playbook_watch($1)", [claim.lease])
  return true
}
