// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { contractComparisonHref } from "../../../src/lib/contract-tabs.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectFolder } from "../../../src/server/project-folders.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL, max: 4 })
const adminUrl = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
adminUrl.username = "postgres"
adminUrl.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminUrl.href })
const browser = await chromium.launch()
const secret = /Zephyrine/i

async function routes() {
  const base = "src/app/"
  const files = (await readdir(base, { recursive: true })).filter(file => /(^|\/)(page|route)\.tsx?$/.test(file) && file.includes("[organisationId]"))
  return Promise.all(files.sort().map(async file => {
    const source = await readFile(join(base, file), "utf8")
    const methods = file.endsWith("page.tsx") ? ["GET"] :
      ["GET", "POST", "PUT", "PATCH", "DELETE"].filter(method => new RegExp(`export (async function|const) ${method}\\b`).test(source))
    assert(methods.length, file)
    return { path: file.replace(/\/(page|route)\.tsx?$/, ""), methods }
  }))
}

try {
  const signIn = async () => {
    const page = await (await browser.newContext()).newPage()
    page.setDefaultTimeout(7500)
    return page
  }
  const owner = await signIn()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisationId = new URL(owner.url()).pathname.split("/")[2]
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const kept = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const lost = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const elsewhere = { organisationId: randomUUID(), actorId, projectId: randomUUID() }
  assert(await createOrganisation(pool, elsewhere, "Separate company"))
  for (const [scope, name] of [[kept, "Quillon project"], [lost, "Zephyrine project"], [elsewhere, "Separate project"]]) {
    assert(await createProject(pool, scope, scope.projectId, name))
  }

  // Sharing opens the pages that work across an owner's organisations.
  for (const scope of [kept, elsewhere]) {
    assert.equal(await changeOrganisationIsolation(pool, scope, (await readOrganisationIsolation(pool, scope)).version, false), "saved")
  }

  // Give the restricted project one record of each common kind.
  assert(await createContract(pool, kept, "Quillon agreement"))
  assert(await createContract(pool, lost, "Zephyrine agreement"))
  const { draft } = await readContract(pool, lost)
  const [clause] = draft.order
  draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text: "Zephyrine wording stays private." }] }]
  const blank = "clause-" + randomUUID()
  draft.order.push(blank)
  draft.clauses[blank] = { type: "doc", attrs: { title: "Zephyrine schedule" }, content: [{ type: "paragraph" }] }
  assert.equal((await saveContract(pool, lost, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const client = randomUUID()
  assert(await createOrganisationClient(pool, lost, client, "Zephyrine client"))
  assert(await linkProjectClient(pool, lost, client))
  const folder = randomUUID()
  assert(await createProjectFolder(pool, lost, folder, null, "Zephyrine folder"))
  assert(await setContractTag(pool, lost, "Zephyrine tag", true))
  const template = await createProjectTemplate(pool, lost, randomUUID(), { name: "Zephyrine outline", purpose: "Zephyrine use.", headings: ["Terms"] })
  assert(template)
  assert(await createClauseNote(pool, lost, { id: randomUUID(), revision: 2, clause, reason: "client", body: "Zephyrine question." }))
  assert.equal(await recordClauseRationale(pool, lost, { id: randomUUID(), clause, revision: 2, outcome: "keep", sources: [],
    replaces: null, reason: "Zephyrine reason." }), "saved")
  assert.equal((await recordClauseProposal(pool, lost, { id: randomUUID(), clause, revision: 2, range: { from: 1, to: 10 },
    original: "Zephyrine", replacement: "Zephyrine revised", reason: "Zephyrine change.", expectedEffect: "None.", scenario: "", sources: [] })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, lost, { id: randomUUID(), revision: 2, name: "Zephyrine version" })
  assert(snapshot && await submitSnapshotForReview(pool, lost, snapshot.id))
  const { findings: [finding] } = await readSnapshotIntegrity(pool, lost, snapshot.id)
  assert.equal(await recordIntegrityDecision(pool, lost, { id: randomUUID(), snapshotId: snapshot.id, finding: finding.id,
    replaces: null, outcome: "confirmed", reason: "Zephyrine finding." }), "saved")
  const run = randomUUID()
  assert(await enqueueIntegrityRun(pool, lost, snapshot.id, run, 3))

  // One editor loses the project, a second never had it and a third belongs to another company.
  const project = scope => `${origin}/workspace/${scope.organisationId}/projects/${scope.projectId}`
  const people = {}
  const started = performance.now()
  for (const [name, scope] of [["revoked", kept], ["twin", kept], ["outsider", elsewhere]]) {
    const page = await signIn()
    const invitee = { name: "Synthetic colleague", email: name + "@example.test", role: "editor", password }
    if (name === "outsider") await delay(Math.max(0, 10_100 - (performance.now() - started)))
    await owner.goto(project(scope) + "/people")
    await registerColleague(owner, page, invitee)
    await enrolFirstSession(page, { origin, ...invitee })
    people[name] = { page, id: (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email).id }
  }
  await owner.goto(project(lost) + "/people")
  const { page: revoked } = people.revoked
  await revoked.goto(await createInvitationLink(owner, { email: "revoked@example.test", role: "editor" }))
  await revoked.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await revoked.waitForURL(project(lost))

  const contractPath = scope => `/workspace/${organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const contractRoute = "workspace/[organisationId]/projects/[projectId]/contracts/[contractId]"
  const json = { "content-type": "application/json" }
  const comparison = new URL(contractComparisonHref(organisationId, contractPath(kept), contractPath(lost)), origin).search
  const pinned = `${lost.projectId}/${lost.contractId}/2/`
  const details = {
    "api/organisations/[organisationId]/contract-tabs": { search: `?tab=${encodeURIComponent(contractPath(lost))}` },
    "api/organisations/[organisationId]/quick-search": { headers: { "x-quick-search": "zephyrine" } },
    "workspace/[organisationId]/clients/copy": { search: `?client=${client}` },
    "workspace/[organisationId]/compare": { search: comparison },
    "workspace/[organisationId]/search/compare": { search: `?left=${pinned}${clause}&right=${pinned}${blank}` },
    [contractRoute + "/checks"]: { search: `?snapshot=${snapshot.id}` },
    [contractRoute + "/checks/progress"]: { search: `?snapshot=${snapshot.id}&run=${run}:queued` },
    [contractRoute + "/checks/report"]: { search: `?snapshot=${snapshot.id}` },
    [contractRoute + "/chat"]: { body: { action: "open" } },
    [contractRoute + "/events"]: { search: `?tab=${randomUUID()}`, body: { sequence: 1, cursor: null } },
    [contractRoute + "/preview"]: { search: "?revision=2" },
    [contractRoute + "/preview/pdf"]: { search: "?revision=2" },
    [contractRoute + "/proposals"]: { search: `?clause=${clause}` },
    [contractRoute + "/proposals/open"]: { search: `?clause=${clause}&revision=2` },
    [contractRoute + "/rationale"]: { search: `?clause=${clause}&revision=2` },
    [contractRoute + "/rationale/recent"]: { search: `?clause=${clause}&revision=2` },
    [contractRoute + "/references"]: { body: { action: "confirm", id: randomUUID(), revision: 2, wording: "" } },
    [contractRoute + "/versions/search"]: { search: "?revision=2" },
    "workspace/[organisationId]/projects/[projectId]/templates/project": { search: `?template=${template.id}&version=${template.version}` },
  }
  const targets = (await routes()).flatMap(({ path, methods }) => methods.map(method => ({ path, method, ...details[path] })))
  async function visit(page, target, ids) {
    const address = `${origin}/${target.path}`.replace("[organisationId]", ids.organisationId ?? organisationId)
      .replace("[projectId]", ids.projectId ?? lost.projectId).replace("[contractId]", ids.contractId ?? lost.contractId)
      .replace("[snapshotId]", ids.snapshotId ?? snapshot.id) + (target.search ?? "")
    assert(!address.includes("["), address)
    // Node's fetch lets the check leave an open event stream after its first part.
    const cookies = await page.context().cookies(origin)
    const abort = new AbortController()
    const response = await fetch(address, { method: target.method, redirect: "manual", signal: abort.signal, headers: {
      cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; "),
      ...(target.method !== "GET" && { origin, ...json }), ...target.headers,
    }, ...(target.method !== "GET" && { body: JSON.stringify(target.body ?? {}) }) })
    const streamed = response.headers.get("content-type")?.startsWith("text/event-stream")
    const text = streamed ? Buffer.from((await response.body.getReader().read()).value).toString() : await response.text()
    if (streamed) abort.abort()
    return { status: response.status, text, cache: response.headers.get("cache-control") ?? "" }
  }
  const failures = []
  const label = target => `${target.method} ${target.path.replace("workspace/[organisationId]", "")}`
  const check = (condition, target, note) => { if (!condition) failures.push(`${label(target)} ${note}`) }

  const each = async operation => {
    const waiting = [...targets]
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let target = waiting.shift(); target; target = waiting.shift()) await operation(target)
    }))
  }

  // The owner reaches each address, so a later refusal is about access. Two need more than access:
  // chat is off by default and a cursor belongs to a tab with an open event stream.
  const conditional = ["chat", "events"].map(name => `POST ${contractRoute}/${name}`)
  await each(async target => {
    const { status, cache } = await visit(owner, target, {})
    if (conditional.includes(`${target.method} ${target.path}`)) return
    check(status !== 404 && status < 500 || target.path.endsWith("/pdf") && status === 503, target, `owner ${status}`)
    check(/no-store/.test(cache), target, `cache ${cache}`)
  })
  const text = async (page, path) => {
    await page.goto(`${origin}/workspace/${organisationId}${path}`)
    await page.getByRole("heading").first().waitFor()
    return page.locator("body").evaluate(body => {
      const copy = body.cloneNode(true)
      copy.querySelectorAll("script, style, [hidden]").forEach(element => element.remove())
      return copy.textContent
    })
  }
  const lists = ["", "/questions", "/notifications", "/search"]
  for (const path of lists) assert.match(await text(revoked, path), secret, path)
  const before = await visit(revoked, targets.find(target => target.path === contractRoute), {})
  assert.equal(before.status, 200)
  assert.match(before.text, secret)

  const grant = (await listProjectAccess(pool, lost)).find(person => person.id === people.revoked.id)
  assert(await revokeProjectAccess(pool, lost, grant.id, grant.grantVersion))
  await each(async target => {
    const restricted = target.path.includes("[projectId]")
    const outside = await visit(people.outsider.page, target, {})
    const missing = await visit(people.outsider.page, target, { organisationId: randomUUID() })
    check(outside.status === missing.status && outside.status >= 400 && !secret.test(outside.text), target, `outsider ${outside.status} ${missing.status}`)
    const after = await visit(revoked, target, {})
    check(!secret.test(after.text), target, "shows the restricted name after revocation")
    if (restricted) {
      const absent = await visit(revoked, target, target.path.includes("[contractId]")
        ? { projectId: randomUUID(), contractId: randomUUID() } : { projectId: randomUUID() })
      check(after.status === absent.status && after.status >= 400, target, `revoked ${after.status} ${absent.status}`)
    }
  })
  assert.deepEqual(failures, [])

  // Lists and counts match those of a colleague who never had the project.
  for (const path of lists) {
    assert.equal(await text(revoked, path), await text(people.twin.page, path), path)
  }

  // Every table holding records checks each row, even for its owner.
  const { rows: relations } = await admin.query(`
    SELECT c.oid::integer AS oid, c.relname AS name, c.relkind AS kind, c.relrowsecurity AND c.relforcerowsecurity AS guarded,
      has_table_privilege('crossclause_app', c.oid, 'SELECT') AS readable,
      ARRAY(SELECT a.attname::text FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
    FROM pg_class AS c WHERE c.relnamespace = 'crossclause'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm') ORDER BY c.relname`)
  assert.deepEqual(relations.filter(item => ["r", "p"].includes(item.kind) && !item.guarded).map(item => item.name), ["owner_bootstrap", "schema_migration"])
  assert.deepEqual(relations.filter(item => ["owner_bootstrap", "schema_migration"].includes(item.name) && item.readable), [])
  const readable = relations.filter(item => item.readable)
  async function count(actor, organisation, item, filter) {
    const connection = await pool.connect()
    try {
      await connection.query("BEGIN READ ONLY")
      await connection.query("SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)", [actor, organisation])
      const { rows: [{ total }] } = await connection.query(
        `SELECT count(*)::integer AS total FROM crossclause.${item.name}${filter ? ` WHERE ${filter[0]} = $1` : ""}`, filter ? [filter[1]] : [])
      return total
    } finally {
      await connection.query("ROLLBACK")
      connection.release()
    }
  }
  const exposed = []
  let populated = 0
  for (const item of readable) {
    if (await count("", "", item)) exposed.push(item.name + " without context")
    if (item.columns.includes("organisation_id")) {
      const own = ["organisation_id", organisationId]
      if (await count(actorId, "", item, own)) exposed.push(item.name + " without an organisation")
      if (await count(people.outsider.id, organisationId, item, own)) exposed.push(item.name + " to an outsider")
    }
    if (item.columns.includes("project_id")) {
      const restricted = ["project_id", lost.projectId]
      if (await count(actorId, organisationId, item, restricted)) populated += 1
      if (await count(people.revoked.id, organisationId, item, restricted)) exposed.push(item.name + " after revocation")
    }
  }
  assert.deepEqual(exposed, [])
  assert(populated >= 15, `Only ${populated} relations held restricted rows.`)

  // Neither person can copy, change or delete a stored record, whatever the server code asks for.
  const { rows: writable } = await admin.query(`
    SELECT c.relname AS name, has_table_privilege('crossclause_app', c.oid, 'DELETE') AS deletes,
      ARRAY(SELECT a.attname::text FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege('crossclause_app', c.oid, a.attnum, 'INSERT')) AS inserts,
      ARRAY(SELECT a.attname::text FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege('crossclause_app', c.oid, a.attnum, 'UPDATE')) AS updates
    FROM pg_class AS c WHERE c.relnamespace = 'crossclause'::regnamespace AND c.relkind = 'r'
      AND EXISTS (SELECT FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attname = 'project_id') ORDER BY c.relname`)
  const written = []
  const refused = { insert: 0, update: 0, delete: 0 }
  for (const { name, deletes, inserts, updates } of writable) {
    const { rows: [record] } = await admin.query(`SELECT to_jsonb(item) AS value FROM crossclause.${name} AS item WHERE project_id = $1 LIMIT 1`, [lost.projectId])
    if (!record) continue
    const attempts = [
      deletes && ["delete", `DELETE FROM crossclause.${name} WHERE project_id = $1`, [lost.projectId]],
      updates.length && ["update", `UPDATE crossclause.${name} SET ${updates[0]} = ${updates[0]} WHERE project_id = $1`, [lost.projectId]],
      inserts.length && ["insert", `INSERT INTO crossclause.${name} (${inserts}) SELECT ${inserts} FROM jsonb_populate_record(NULL::crossclause.${name}, $1)`, [record.value]],
    ].filter(Boolean)
    for (const person of [people.revoked.id, people.outsider.id]) {
      for (const [kind, statement, values] of attempts) {
        const connection = await pool.connect()
        try {
          await connection.query("BEGIN")
          await connection.query("SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)", [person, organisationId])
          const result = await connection.query(statement, values).catch(error => error)
          if (result instanceof Error ? result.code === "42501" : result.rowCount === 0) refused[kind] += 1
          else written.push(`${kind} ${name} ${result.message ?? result.rowCount}`)
        } finally {
          await connection.query("ROLLBACK")
          connection.release()
        }
      }
    }
  }
  assert.deepEqual(written, [])
  assert(refused.insert >= 20 && refused.update >= 6 && refused.delete >= 2, JSON.stringify(refused))
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
