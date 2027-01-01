// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { depthFor, modelFor, type ReasoningDepth } from "../lib/model-chat.ts"
import { automationRuns, type AutomationCommand, type AutomationProject, type AutomationResult,
  type AutomationRule, type AutomationSettings, type AutomationTarget } from "../lib/playbook-automation.ts"
import type { PlaybookRef } from "../lib/playbook-intelligence.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { exact } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { modelConnection } from "./model-catalogue.ts"
import { conversionRate } from "./openai.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { intelligenceInstructions } from "./playbook-evidence.ts"
import { runPlaybookIntelligence } from "./playbook-intelligence.ts"
import { playbookAssociation } from "./playbook-records.ts"
import { reviewTickets } from "./review-ticket.ts"

type Route = { route: string; depth: ReasoningDepth; locale: "en-GB" | "ru" }
type Offer = AutomationSettings & Route & { expires: number; pin: string; samplePin: string }
type Grant = AutomationTarget & Route & {
  scope: OrganisationScope
  factorConfirmed: boolean
  version: number
  runs: number
  runPence: number
  pin: string
}
type Lease = { payload: Buffer; lease: string }
type Attempt = { state: AutomationRule["state"]; pence?: number }
const denied = { status: "denied" } as const
const changed = { status: "changed" } as const
const invalid = { status: "invalid" } as const
const validVersion = (n: number) => Number.isInteger(n) && n >= 0 && n < 2_147_483_647
const uuid = (value: unknown): value is string => typeof value === "string" && validUuid(value)
const ruleKey = "(organisation_id, project_id, actor_id, playbook_id) = ($1,$2,$3,$4)"
const ids = (scope: OrganisationScope, target: AutomationTarget) =>
  [scope.organisationId, target.projectId, scope.actorId, target.playbook.id]
const clear = "ticket = NULL, claimed_at = NULL, claimed_contract_id = NULL, claimed_revision = NULL"
const tickets = reviewTickets<Offer>("playbook-automation-v1")
// The playbook is the subject of this project-level approval, including
// when no agreement exists in the project yet.
function subject(scope: OrganisationScope, target: AutomationTarget): ContractScope {
  return { ...scope, projectId: target.projectId, contractId: target.playbook.id }
}

async function list(client: PoolClient, scope: OrganisationScope, secret: string, factorConfirmed: boolean,
  playbook: PlaybookRef): Promise<AutomationResult> {
  // Resolve the playbook in an editable agreement context, as in the
  // library. An empty destination still needs a separate project grant.
  const { rows: examples } = await client.query<{ projectId: string; contractId: string }>(`
    SELECT DISTINCT ON (c.project_id) c.project_id AS "projectId", c.contract_id AS "contractId"
    FROM crossclause.contract c JOIN crossclause.organisation o USING (organisation_id)
    WHERE c.organisation_id = $1 AND ($2 OR NOT o.two_factor_required)
      AND crossclause.can_edit_project(c.organisation_id, c.project_id)
  `, [scope.organisationId, factorConfirmed])
  let clientId: string | null | undefined
  for (const example of examples) {
    const books = await selectedPlaybooks(client, { ...scope, ...example }, secret, [playbook], false)
    if (books) {
      clientId = books[0].clientId
      break
    }
  }
  if (clientId === undefined) return denied
  const { rows: projects } = await client.query<AutomationProject>(`
    SELECT p.project_id AS "projectId", p.name, a.run_pence AS "runPence", a.monthly_pence AS "monthlyPence"
    FROM crossclause.project p CROSS JOIN LATERAL crossclause.project_ai_policy($1, p.project_id) a
    WHERE p.organisation_id = $1 AND p.archived_at IS NULL AND crossclause.can_edit_project($1,p.project_id)
      AND a.provider IN ('openai','compatible') AND 'review' = ANY(a.purposes)
      AND a.fields @> ARRAY['question','document']
      AND ($2::uuid IS NULL OR EXISTS (SELECT FROM crossclause.project_client pc
        WHERE (pc.organisation_id, pc.project_id, pc.client_id) = ($1, p.project_id, $2)))
    ORDER BY p.name, p.project_id
  `, [scope.organisationId, clientId])
  const { rows } = await client.query(`
    SELECT a.*, c.title,
      (SELECT count(*)::integer FROM crossclause.playbook_queue q
       WHERE (q.organisation_id,q.project_id,q.actor_id,q.playbook_id)
           = (a.organisation_id,a.project_id,a.actor_id,a.playbook_id)) AS queued
    FROM crossclause.playbook_automation a LEFT JOIN crossclause.contract c
      ON (c.organisation_id,c.project_id,c.contract_id) = (a.organisation_id,a.project_id,a.last_contract_id)
    WHERE a.organisation_id = $1 AND a.actor_id = $2 AND a.playbook_id = $3 AND a.project_id = ANY($4::uuid[])
  `, [scope.organisationId, scope.actorId, playbook.id, projects.map(p => p.projectId)])
  return { status: "ok", projects, rules: rows.map(row => ({
    projectId: row.project_id, playbook, version: row.version, enabled: row.enabled,
    runs: row.runs, remaining: row.remaining, runPence: row.run_pence, spentPence: Number(row.spent_pence),
    state: row.ticket ? "running" : row.queued ? "pending" : row.outcome, queued: row.queued,
    last: row.title ? { contractId: row.last_contract_id, title: row.title, revision: row.last_revision } : null,
  })) }
}

// Recompute from current server data at activation, admission and storage.
// Never persist the example wording, credentials or private search phrases.
async function basis(client: PoolClient, scope: OrganisationScope, secret: string, factorConfirmed: boolean,
  settings: AutomationTarget & Route, source: ContractScope, lock: boolean) {
  const { projectId, playbook, route, locale, depth } = settings
  const model = modelConnection(route)
  const rate = conversionRate()
  if (!model || rate === null || !documentConversationsEnabled()) return
  const books = await selectedPlaybooks(client, source, secret, [playbook], lock)
  if (!books) return
  const { clientId } = books[0]
  if (lock && source.projectId !== projectId) {
    await client.query(`
      SELECT pg_advisory_xact_lock_shared(hashtextextended('project-client-link:' || $1::uuid::text || ':' || $2::uuid::text, 0))
    `, [scope.organisationId, projectId])
  }
  const { rows: [row] } = await client.query(`
    SELECT extract(epoch FROM p.created_at)::text AS created, a.version, a.run_pence, o.two_factor_version,
      pc.association_id
    FROM crossclause.project p JOIN crossclause.organisation o USING (organisation_id)
    CROSS JOIN crossclause.project_ai_policy($1,$2) a
    LEFT JOIN crossclause.project_client pc ON (pc.organisation_id,pc.project_id,pc.client_id) = ($1,$2,$3)
    WHERE (p.organisation_id,p.project_id) = ($1,$2) AND p.archived_at IS NULL
      AND ($3::uuid IS NULL OR pc.association_id IS NOT NULL) AND ($4 OR NOT o.two_factor_required)
      AND 'review' = ANY(a.purposes) AND a.fields @> ARRAY['question','document']
      AND crossclause.can_edit_project($1,$2)
  `, [scope.organisationId, projectId, clientId, factorConfirmed])
  if (!row) return
  const pin = createHmac("sha256", secret).update(JSON.stringify([
    "automation-basis-v1", ...ids(scope, settings), playbook.version, row.created, row.version, row.two_factor_version,
    clientId, row.association_id, route, depth, model, rate, intelligenceInstructions("assess", locale),
  ])).digest("base64url")
  return { pin, clientId, runPence: row.run_pence }
}

async function snapshot(client: PoolClient, scope: OrganisationScope, secret: string, factorConfirmed: boolean,
  settings: AutomationSettings & Route, lock: boolean) {
  const { sample, version } = settings
  const { rows: [row] } = await client.query(`
    SELECT extract(epoch FROM c.created_at)::text AS created, a.version AS policy, w.version, w.ticket
    FROM crossclause.contract c CROSS JOIN crossclause.project_ai_policy($1,$2) a
    LEFT JOIN crossclause.playbook_automation w
      ON (w.organisation_id,w.project_id,w.actor_id,w.playbook_id) = ($1,$5,$6,$7)
    WHERE (c.organisation_id,c.project_id,c.contract_id,c.head_revision) = ($1,$2,$3,$4)
      AND crossclause.can_edit_project($1,$2)
    ${lock ? "FOR SHARE OF c" : ""}
  `, [scope.organisationId, sample.projectId, sample.contractId, sample.revision,
    settings.projectId, scope.actorId, settings.playbook.id])
  if (!row || (row.version ?? 0) !== version || row.ticket) return
  const now = await basis(client, scope, secret, factorConfirmed, settings, { ...scope, ...sample }, lock)
  if (!now) return
  const association = await playbookAssociation(client, { ...scope, ...sample }, now.clientId)
  if (now.clientId && !association) return
  return { ...now, samplePin: [row.created, row.policy, association].join("/") }
}

async function preview(pool: Pool, scope: OrganisationScope, secret: string, factorConfirmed: boolean,
  command: AutomationSettings): Promise<AutomationResult> {
  const { sample, playbook, projectId, runPence, locale } = command
  if (!exact(command, ["action", "projectId", "playbook", "sample", "runs", "runPence", "version", "locale"]) ||
      !exact(sample, ["projectId", "contractId", "revision"]) || !uuid(sample.projectId) || !uuid(sample.contractId) ||
      !validVersion(sample.revision) || !sample.revision || !validVersion(command.version) ||
      !automationRuns.some(n => n === command.runs) || !Number.isInteger(runPence) || runPence < 0 || runPence > 100_000_000 ||
      (locale !== "en-GB" && locale !== "ru")) return invalid
  const policy = await readProjectAiPolicy(pool, { ...scope, projectId })
  if (!policy) return denied
  const route = modelFor("review", policy.policy.routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", policy.policy.routes) : "auto"
  const settings = { ...command, route, depth }
  const now = await withOrganisationRead(pool, scope, client =>
    snapshot(client, scope, secret, factorConfirmed, settings, false), "snapshot")
  if (!now) return changed
  if (runPence > now.runPence) return { status: "budget" }
  const sampleResult = await runPlaybookIntelligence(pool, { ...scope, ...sample }, secret,
    { action: "assess", playbook, route, locale, depth, revision: sample.revision })
  if (sampleResult.status !== "preview") return "pence" in sampleResult ? changed : sampleResult
  const { approval: _, status: __, ...quote } = sampleResult
  const expires = Date.now() + 300_000
  const ticket = quote.maxPence <= runPence ? tickets.issue(secret, subject(scope, command),
    { ...settings, expires, pin: now.pin, samplePin: now.samplePin }) : ""
  return { status: "preview", quote, ticket, expires }
}

export async function managePlaybookAutomation(pool: Pool, scope: OrganisationScope, secret: string,
  factorConfirmed: boolean, command: AutomationCommand): Promise<AutomationResult> {
  if (!secret || !documentConversationsEnabled() || typeof factorConfirmed !== "boolean" ||
      !uuid(scope?.actorId) || !uuid(scope?.organisationId)) return denied
  if (!exact(command?.playbook, ["id", "version"]) || !uuid(command.playbook.id) ||
      !validVersion(command.playbook.version) || !command.playbook.version) return invalid
  const { playbook } = command
  if (command.action === "list") {
    if (!exact(command, ["action", "playbook"])) return invalid
    return withOrganisationRead(pool, scope, client => list(client, scope, secret, factorConfirmed, playbook), "snapshot")
  }
  if (!uuid(command.projectId)) return invalid
  if (command.action === "preview") return preview(pool, scope, secret, factorConfirmed, command)
  if (command.action === "disable" && exact(command, ["action", "projectId", "playbook", "version"]) &&
      validVersion(command.version)) {
    return withOrganisationWrite(pool, scope, async client => {
      const result = await client.query(`
        UPDATE crossclause.playbook_automation SET enabled = false, version = version + 1, outcome = 'disabled'
        WHERE ${ruleKey} AND version = $5 AND playbook_version = $6 AND enabled
      `, [...ids(scope, command), command.version, playbook.version])
      return result.rowCount ? list(client, scope, secret, factorConfirmed, playbook) : changed
    })
  }
  if (command.action !== "enable" || !exact(command, ["action", "projectId", "playbook", "ticket"])) return invalid
  const offer = tickets.read(secret, subject(scope, command), command.ticket)
  if (!offer) return invalid
  if (offer === "expired" || Date.now() >= offer.expires) return { status: "expired" }
  if (offer.playbook.version !== playbook.version || offer.playbook.id !== playbook.id || offer.projectId !== command.projectId) return changed
  return withOrganisationWrite(pool, scope, async client => {
    for (const prefix of ["organisation-member-revocation:", "schedule-access:"]) {
      await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1 || $2::uuid::text, 0))",
        [prefix, scope.organisationId])
    }
    const now = await snapshot(client, scope, secret, factorConfirmed, offer, true)
    if (!now || offer.pin !== now.pin || offer.samplePin !== now.samplePin || Date.now() >= offer.expires) return changed
    const { version, runs, runPence, pin, projectId, route, depth, locale } = offer
    const grant: Grant = {
      scope: { actorId: scope.actorId, organisationId: scope.organisationId }, projectId, playbook, factorConfirmed,
      version: version + 1, runs, runPence, pin, route, depth, locale,
    }
    const values = [playbook.version, now.clientId, sealEnvelope(secret, "playbook-automation", grant),
      runs, runPence, offer.sample.projectId]
    const result = !version
      ? await client.query(`
          INSERT INTO crossclause.playbook_automation (organisation_id,project_id,playbook_id,playbook_version,
            client_id,sealed,runs,remaining,run_pence,sample_project_id,version)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,1) ON CONFLICT DO NOTHING
        `, [scope.organisationId, projectId, playbook.id, ...values])
      : await client.query(`
          UPDATE crossclause.playbook_automation SET playbook_version = $5, client_id = $6, sealed = $7,
            runs = $8, remaining = $8, run_pence = $9, sample_project_id = $10, version = version + 1, enabled = true,
            outcome = 'waiting', spent_pence = 0, last_contract_id = NULL, last_revision = NULL, ${clear}
          WHERE ${ruleKey} AND version = $11 AND ticket IS NULL
        `, [...ids(scope, command), ...values, version])
    return result.rowCount ? list(client, scope, secret, factorConfirmed, playbook) : changed
  })
}

type Work = { contractId: string; revision: number }
async function assess(pool: Pool, secret: string, lease: Lease, grant: Grant, work: Work): Promise<Attempt> {
  const { scope, projectId, playbook, route, depth, locale, runPence, factorConfirmed } = grant
  const target = { ...scope, projectId, contractId: work.contractId }
  const request = { action: "assess", revision: work.revision, playbook, route, depth, locale } as const
  const sample = await runPlaybookIntelligence(pool, target, secret, request)
  if (sample.status === "empty") return { state: "empty" }
  if (sample.status !== "preview") return { state: sample.status === "budget" ? "budget" : "changed" }
  if (sample.maxPence > runPence) return { state: "budget" }
  const result = await runPlaybookIntelligence(pool, target, secret, request, sample.approval, {
    alert: true,
    async current(client, lock) {
      const now = await basis(client, scope, secret, factorConfirmed, grant, target, false)
      if (!now || now.pin !== grant.pin) return false
      const allowed = await client.query(`
        SELECT FROM crossclause.playbook_automation
        WHERE ${ruleKey} AND ticket = $5 AND sealed = $6 AND version = $7 AND enabled
          AND claimed_contract_id = $8 AND claimed_revision = $9 AND playbook_version = $10
          AND remaining BETWEEN 1 AND $11 AND run_pence = $12
        ${lock ? "FOR UPDATE" : ""}
      `, [...ids(scope, grant), lease.lease, lease.payload, grant.version, work.contractId,
        work.revision, playbook.version, grant.runs, runPence])
      return allowed.rowCount === 1
    },
  })
  if (result.status === "assessed") return { state: "completed", pence: result.pence }
  const { status } = result
  const state = status === "budget" || status === "uncertain" || status === "withheld" ||
    status === "invalidAnswer" || status === "unavailable" ? status : "changed"
  return { state, pence: "pence" in result ? result.pence : undefined }
}

async function finish(pool: Pool, lease: Lease, grant: Grant, work: Work, attempt: Attempt) {
  const { scope } = grant
  return withOrganisationWrite(pool, scope, async client => {
    const { rows: [row] } = await client.query(`
      SELECT c.head_revision, a.remaining
      FROM crossclause.playbook_automation a JOIN crossclause.contract c
        ON (c.organisation_id,c.project_id,c.contract_id) = (a.organisation_id,a.project_id,a.claimed_contract_id)
      WHERE (a.organisation_id,a.project_id,a.actor_id,a.playbook_id) = ($1,$2,$3,$4)
        AND a.ticket = $5 AND a.sealed = $6 FOR SHARE OF c
    `, [...ids(scope, grant), lease.lease, lease.payload])
    if (!row) return false
    const used = attempt.pence !== undefined || attempt.state === "uncertain"
    const remaining = row.remaining - (used ? 1 : 0)
    const superseded = work.revision !== row.head_revision &&
      ["completed", "empty", "changed", "withheld"].includes(attempt.state)
    const keep = superseded || attempt.state === "completed" || attempt.state === "empty"
    const state = keep && !remaining ? "exhausted" : superseded ? "skipped" : attempt.state
    const updated = await client.query(`
      UPDATE crossclause.playbook_automation SET
        outcome = CASE WHEN enabled OR $6 = 'uncertain' THEN $6 ELSE 'disabled' END,
        enabled = enabled AND $7, remaining = $8, spent_pence = spent_pence + $9,
        last_contract_id = claimed_contract_id, last_revision = claimed_revision, ${clear}
      WHERE ${ruleKey} AND ticket = $5
    `, [...ids(scope, grant), lease.lease, state, keep && remaining > 0, remaining, attempt.pence ?? 0])
    return updated.rowCount === 1
  })
}

export async function processPlaybookAutomation(pool: Pool, secret: string) {
  if (!secret || !documentConversationsEnabled()) return false
  const { rows: [lease] } = await pool.query<Lease>("SELECT * FROM crossclause.claim_playbook_automation()")
  if (!lease) return false
  try {
    const grant = openEnvelope<Grant>(secret, "playbook-automation", lease.payload)
    const work = await withOrganisationRead(pool, grant.scope, async client => {
      const { rows } = await client.query<Work>(`
        SELECT claimed_contract_id AS "contractId", claimed_revision AS revision
        FROM crossclause.playbook_automation WHERE ${ruleKey} AND ticket = $5 AND sealed = $6
      `, [...ids(grant.scope, grant), lease.lease, lease.payload])
      return rows[0]
    })
    if (work) {
      const attempt = await assess(pool, secret, lease, grant, work)
      if (await finish(pool, lease, grant, work, attempt)) return true
    }
  } catch {
    // Do not retry after a possibly billable interruption.
  }
  await pool.query("SELECT crossclause.stop_playbook_automation($1)", [lease.lease])
  return true
}
