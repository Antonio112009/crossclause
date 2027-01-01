// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { PNG } from "pngjs"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { contractComparisonHref } from "../../../src/lib/contract-tabs.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { changeContractLetterhead, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation, listOrganisationMembers, revokeOrganisationMember } from "../../../src/server/organisations.ts"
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

  const letterhead = randomUUID()
  const image = new PNG({ width: 80, height: 24 })
  image.data.fill(120)
  const logo = new File([PNG.sync.write(image)], "logo.png", { type: "image/png" })
  assert.equal(await saveLetterhead(pool, lost, { id: letterhead, base: 0, requestId: randomUUID(), logo, details: { ...plainLetterhead, name: "Zephyrine layout" } }), "saved")
  assert.equal((await changeContractLetterhead(pool, lost, { requestId: randomUUID(), base: 2, selection: { id: letterhead, version: 1 } })).status, "saved")

  const link = { id: randomUUID(), projectId: lost.projectId, contractId: lost.contractId, clause, revision: 2,
    relationship: "obligation", wording: "a link" }
  assert(await linkContractClause(pool, kept, link))
  const { draft: open } = await readContract(pool, kept)
  open.clauses[open.order[0]].content = [{ type: "paragraph", content: [{ type: "textVariable", attrs: referenceVariable(link.id, "a link") }] }]
  assert.equal((await saveContract(pool, kept, { requestId: randomUUID(), base: 1, draft: open })).status, "saved")
  assert.equal(await saveCompanyBankDetails(pool, kept, { base: 0, requestId: randomUUID(), instructions: "Zephyrine account 12345678" }), "saved")

  // One editor loses the project, a second never had it and a third belongs to another company.
  const project = scope => `${origin}/workspace/${scope.organisationId}/projects/${scope.projectId}`
  const people = {}
  const started = performance.now()
  const join = async (name, scope) => {
    const page = await signIn()
    const invitee = { name: "Synthetic colleague", email: name + "@example.test", role: "editor", password }
    await owner.goto(project(scope) + "/people")
    await registerColleague(owner, page, invitee)
    await enrolFirstSession(page, { origin, ...invitee })
    people[name] = { page, id: (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email).id }
  }
  await join("revoked", kept)
  await join("twin", kept)
  await owner.goto(project(lost) + "/people")
  const { page: revoked } = people.revoked
  await revoked.goto(await createInvitationLink(owner, { email: "revoked@example.test", role: "editor" }))
  await revoked.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await revoked.waitForURL(project(lost))
  // Sign-up is limited in each ten seconds, so the third person joins while the owner's pages are read.
  const outsiderJoined = delay(Math.max(0, 10_100 - (performance.now() - started))).then(() => join("outsider", elsewhere))
  const secondTab = async page => {
    const tab = await page.context().newPage()
    tab.setDefaultTimeout(7500)
    return tab
  }
  const [ownerTab, revokedTab] = await Promise.all([owner, revoked].map(secondTab))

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
    [contractRoute + "/proposals/open"]: { search: `?clause=${clause}&revision=3` },
    [contractRoute + "/rationale"]: { search: `?clause=${clause}&revision=2` },
    [contractRoute + "/rationale/recent"]: { search: `?clause=${clause}&revision=2` },
    [contractRoute + "/references"]: { body: { action: "link", id: randomUUID(), revision: 2, clause: open.order[0],
      wording: "a link", relationship: "obligation", target: { projectId: kept.projectId, contractId: kept.contractId } } },
    [contractRoute + "/versions/search"]: { search: "?revision=2" },
    "workspace/[organisationId]/projects/[projectId]/templates/project": { search: `?template=${template.id}&version=${template.version}` },
  }
  const file = { path: contractRoute + "/preview", method: "GET", search: "?revision=3&asset=logo" }
  const targets = (await routes()).flatMap(({ path, methods }) => methods.map(method => ({ path, method, ...details[path] }))).concat(file)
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
      ...(target.path === "workspace/[organisationId]/tasks/refresh" && {
        "x-crossclause-actor": Object.values(people).find(person => person.page === page)?.id ?? actorId,
      }),
    }, ...(target.method !== "GET" && { body: JSON.stringify(target.body ?? {}) }) })
    const streamed = response.headers.get("content-type")?.startsWith("text/event-stream")
    const text = streamed ? Buffer.from((await response.body.getReader().read()).value).toString() : await response.text()
    if (streamed) abort.abort()
    return { status: response.status, text, cache: response.headers.get("cache-control") ?? "" }
  }
  assert.equal((await owner.request.get(origin + contractPath(lost) + "/preview" + file.search)).headers()["content-type"], "image/png")
  const failures = []
  const label = target => `${target.method} ${target.path.replace("workspace/[organisationId]", "")}`
  const check = (condition, target, note) => { if (!condition) failures.push(`${label(target)} ${note}`) }

  const each = async operation => {
    const waiting = [...targets]
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let target = waiting.shift(); target; target = waiting.shift()) await operation(target)
    }))
  }

  // The owner reaches each address, so a later refusal is about access.
  // An events cursor also needs a tab with an open event stream.
  // The others save a link, open the named versions or lack the PDF renderer.
  const expected = {
    "GET workspace/[organisationId]/compare": 307,
    [`POST ${contractRoute}/references`]: 204,
    [`POST ${contractRoute}/preview/pdf`]: 503,
    [`GET ${contractRoute}/versions/[snapshotId]/print/pdf`]: 503,
  }
  const opened = new Map()
  for (const [author, goal] of [[actorId, "Zephyrine owner task"], [people.revoked.id, "Zephyrine editor task"]]) {
    const scope = { ...lost, actorId: author }
    const conversation = randomUUID()
    assert(await startDocumentConversation(pool, scope, conversation, goal))
    const { revision } = await readContract(pool, scope)
    const run = dispatch => runChatReviewPlan(pool, scope, "fixture-task", { conversation, revision, goal,
      steps: ["integrity"], role: "supplier", profile: "negotiator", locale: "en-GB" }, dispatch)
    const quote = await run()
    assert.equal(quote.status, "preview")
    assert.equal((await run({ approval: quote.approval, index: 0 })).status, "completed")
  }
  const taskList = targets.find(target => target.path === "workspace/[organisationId]/tasks/refresh")
  const authorTasks = await visit(revoked, taskList, {})
  assert.equal(authorTasks.status, 200)
  assert.match(authorTasks.text, /Zephyrine editor task/)
  assert.doesNotMatch(authorTasks.text, /Zephyrine owner task/)
  const conditional = [`POST ${contractRoute}/events`]
  await each(async target => {
    const { status, cache, text } = await visit(owner, target, {})
    opened.set(target, { status, named: secret.test(text) })
    if (conditional.includes(`${target.method} ${target.path}`)) return
    check(status === (expected[`${target.method} ${target.path}`] ?? 200), target, `owner ${status}`)
    check(/no-store/.test(cache), target, `cache ${cache}`)
  })
  const text = async (page, path) => {
    await page.goto(`${origin}/workspace/${organisationId}${path}`)
    await page.getByRole("heading").first().waitFor()
    // Compare the complete graph, including the zoom reported after fitting the visible contracts.
    if (path.split("?")[0].endsWith("/map")) await page.locator(".graph-zoom").getByText(/^\d+%$/).waitFor()
    return page.locator("body").evaluate(body => {
      const copy = body.cloneNode(true)
      copy.querySelectorAll("script, style, [hidden]").forEach(element => element.remove())
      return copy.textContent
    })
  }
  const lists = ["", "/questions", "/notifications", "/search"]
  for (const path of lists) assert.match(await text(revoked, path), secret, path)
  const openPages = [`/projects/${kept.projectId}`, `/projects/${kept.projectId}/map`, `/projects/${kept.projectId}/contracts/${kept.contractId}`]
  const references = async page => {
    const response = await page.request.get(origin + contractPath(kept) + "/references")
    assert.equal(response.status(), 200)
    return response.text()
  }
  assert((await references(revoked)).includes(lost.contractId))
  assert.match(await text(revoked, openPages[1]), secret)
  // A name can only disappear from an organisation page that showed it. These never do.
  assert.deepEqual([...opened].filter(([target, item]) => !item.named && !target.path.includes("[projectId]"))
    .map(([target]) => target.path.split("[organisationId]")[1]).sort(),
  ["", "/clients/copy", "/compare", "/members", "/ownership", "/profile", "/project-deletions", "/search/organisations", "/security", "/tasks"])
  // Restricted identifiers may also arrive in the query of a page that stays open.
  const query = (project, contract, folderId, snapshotId) => [
    `/projects/${kept.projectId}/map?contract=${contract}&clause=${clause}`,
    `/projects/${kept.projectId}/folders?folder=${folderId}`,
    `/projects/${kept.projectId}/templates/project?contract=${contract}&snapshot=${snapshotId}`,
    `/search?project=${project}`,
    `/notifications?project=${project}`,
  ]
  const destinations = [`project=${lost.projectId}&contract=${lost.contractId}`, "contracts"]
  const destination = async (page, search) => {
    const response = await page.request.get(`${origin}${contractPath(kept)}/references?${search}`)
    return { status: response.status(), text: await response.text() }
  }
  for (const search of destinations) assert.match((await destination(owner, search)).text, secret, search)
  const asked = query(lost.projectId, lost.contractId, folder, snapshot.id)
  // A folder or template page never takes its source from another project, even for the owner.
  for (const path of asked) assert.equal(secret.test(await text(ownerTab, path)), !/folders|templates/.test(path), path)
  const before = await visit(revoked, targets.find(target => target.path === contractRoute), {})
  assert.equal(before.status, 200)
  assert.match(before.text, secret)

  await outsiderJoined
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
      check(after.status !== opened.get(target).status || conditional.includes(`${target.method} ${target.path}`), target, "same status as the owner")
    }
  })
  assert.deepEqual(failures, [])

  // Lists and counts match those of a colleague who never had the project.
  for (const path of [...lists, ...openPages]) {
    const [shown, reference] = await Promise.all([revoked, people.twin.page].map(page => text(page, path)))
    assert.doesNotMatch(shown, secret, path)
    // A contract also shows who else has it open.
    if (path !== openPages[2]) assert.equal(shown, reference, path)
  }
  await Promise.all([revoked, people.twin.page].map(page => page.goto(origin + "/workspace")))
  assert.equal(await revoked.locator("main").innerText(), await people.twin.page.locator("main").innerText())
  // The link itself stays, without a name or an address for its destination.
  const remaining = await references(revoked)
  assert.equal(remaining, await references(people.twin.page))
  assert(!secret.test(remaining) && !remaining.includes(lost.contractId) && !remaining.includes(lost.projectId))
  for (const [index, path] of query(...Array.from({ length: 4 }, randomUUID)).entries()) {
    const [shown, unknown] = await Promise.all([text(revoked, asked[index]), text(revokedTab, path)])
    assert.doesNotMatch(shown, secret, asked[index])
    assert.equal(shown, unknown, asked[index])
  }
  assert.deepEqual(await destination(revoked, destinations[0]), await destination(revoked, `project=${randomUUID()}&contract=${randomUUID()}`))
  assert.doesNotMatch((await destination(revoked, destinations[1])).text, secret)
  for (const path of ["compare", "search/compare"]) {
    const target = targets.find(item => item.path === "workspace/[organisationId]/" + path)
    assert.equal((await visit(revoked, target, {})).status, 404, path)
  }

  // Every table holding records checks each row, even for its owner.
  const { rows: relations } = await admin.query(`
    SELECT c.oid::integer AS oid, c.relname AS name, c.relkind AS kind, c.relrowsecurity AND c.relforcerowsecurity AS guarded, c.reloptions AS options,
      has_table_privilege('crossclause_app', c.oid, 'SELECT') AS readable,
      ARRAY(SELECT a.attname::text FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
    FROM pg_class AS c WHERE c.relnamespace = 'crossclause'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm') ORDER BY c.relname`)
  assert.deepEqual(relations.filter(item => ["r", "p"].includes(item.kind) && !item.guarded).map(item => item.name), ["owner_bootstrap", "schema_migration"])
  assert.deepEqual(relations.filter(item => ["owner_bootstrap", "schema_migration"].includes(item.name) && item.readable), [])
  const views = relations.filter(item => item.kind === "v")
  assert(views.length)
  assert.deepEqual(views.filter(item => !item.options?.includes("security_invoker=true")).map(item => item.name), [])
  const readable = relations.filter(item => item.readable)
  const become = (connection, actor, organisation) => connection.query(
    "SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)", [actor, organisation])
  // Nothing tried here is kept.
  async function attempt(actor, organisation, operation) {
    const connection = await pool.connect()
    try {
      await connection.query("BEGIN")
      await become(connection, actor, organisation)
      return await operation(connection)
    } finally {
      await connection.query("ROLLBACK")
      connection.release()
    }
  }
  const count = (actor, organisation, item, filter) => attempt(actor, organisation, async connection => (await connection.query(
    `SELECT count(*)::integer AS total FROM crossclause.${item.name}${filter ? ` WHERE ${filter[0]} = $1` : ""}`, filter ? [filter[1]] : [])).rows[0].total)
  const exposed = []
  let populated = 0
  for (const item of readable) {
    if (await count("", "", item)) exposed.push(item.name + " without context")
    if (item.columns.includes("organisation_id")) {
      const own = ["organisation_id", organisationId]
      if (await count(actorId, "", item, own)) exposed.push(item.name + " without an organisation")
      if (await count("", organisationId, item, own)) exposed.push(item.name + " without an actor")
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
        AND has_column_privilege('crossclause_app', c.oid, a.attnum, 'UPDATE')) AS updates,
      EXISTS (SELECT FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attname = 'project_id') AS project
    FROM pg_class AS c WHERE c.relnamespace = 'crossclause'::regnamespace AND c.relkind = 'r'
      AND EXISTS (SELECT FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attname = 'organisation_id') ORDER BY c.relname`)
  const written = []
  const refused = { insert: 0, update: 0, delete: 0 }
  const inert = []
  for (const { name, deletes, inserts, updates, project } of writable) {
    const [key, id] = project ? ["project_id", lost.projectId] : ["organisation_id", organisationId]
    const { rows: [record] } = await admin.query(`SELECT to_jsonb(item) AS value FROM crossclause.${name} AS item WHERE ${key} = $1 LIMIT 1`, [id])
    if (!record) continue
    const statements = [
      deletes && ["delete", `DELETE FROM crossclause.${name} WHERE ${key} = $1`, [id]],
      updates.length && ["update", `UPDATE crossclause.${name} SET ${updates[0]} = ${updates[0]} WHERE ${key} = $1`, [id]],
      inserts.length && ["insert", `INSERT INTO crossclause.${name} (${inserts}) SELECT ${inserts} FROM jsonb_populate_record(NULL::crossclause.${name}, $1)`, [record.value]],
    ].filter(Boolean)
    for (const [kind, statement, values] of statements) {
      const run = person => attempt(person, organisationId, connection => connection.query(statement, values).catch(error => error))
      for (const person of project ? [people.revoked.id, people.outsider.id] : [people.outsider.id]) {
        const result = await run(person)
        if (result instanceof Error ? result.code === "42501" : result.rowCount === 0) refused[kind] += 1
        else written.push(`${kind} ${name} ${result.message ?? result.rowCount}`)
      }
      // The same statement reaches the record for its owner.
      const control = await run(actorId)
      if (kind === "insert" ? control.code === "42501" : !control.rowCount) inert.push(`${kind} ${name}`)
    }
  }
  assert.deepEqual(written, [])
  // Only a worker finishes a check and an accepted invitation is final, even for the owner.
  assert.deepEqual(inert, ["update integrity_run", "update project_invitation"])
  assert(refused.insert >= 30 && refused.update >= 12 && refused.delete >= 2, JSON.stringify(refused))

  // Functions that run with wider rights repeat the check themselves.
  const { rows: [{ joined }] } = await admin.query(
    "SELECT extract(epoch FROM joined_at)::text AS joined FROM crossclause.membership WHERE (organisation_id, account_id) = ($1, $2)", [organisationId, people.twin.id])
  const twin = people.twin.id
  const twinGrant = (await listProjectAccess(pool, kept)).find(person => person.id === twin)
  const offer = randomUUID()
  const spare = randomUUID()
  assert(await createOrganisationClient(pool, kept, spare, "Spare client"))
  const aiProject = [organisationId, lost.projectId]
  const aiRun = [...aiProject, randomUUID()]
  const approval = "$1, 0, true, 'openai', ARRAY['chat'], ARRAY[$2::uuid], ARRAY['question'], 1024, 30, 100, 10"
  const reservation = "$1, $2, $3, 1, 'openai', 'chat', ARRAY['question'], 32, 30, 10"
  async function approveAi(connection) {
    const { rows } = await connection.query(`SELECT crossclause.save_ai_policy(${approval}) AS saved`, aiProject)
    assert(rows[0].saved)
    return []
  }
  const calls = {
    my_contract_calls: ["", [], async connection => {
      await approveAi(connection)
      const { rows } = await connection.query(`SELECT crossclause.reserve_ai_run(${reservation},
        $4, created_at, 'gpt-6.2-sol', 100) AS result FROM crossclause.contract
        WHERE (organisation_id, project_id, contract_id) = ($1, $2, $4)`, [...aiRun, lost.contractId])
      assert.equal(rows[0].result, "reserved")
      return []
    }],
    save_ai_policy: [approval, aiProject],
    project_ai_policy: ["$1, $2", aiProject, approveAi],
    reserve_ai_run: [reservation, aiRun, approveAi],
    settle_ai_run: ["$1, $2, $3, 7", aiRun, async connection => {
      await approveAi(connection)
      const { rows } = await connection.query(`SELECT crossclause.reserve_ai_run(${reservation}) AS result`, aiRun)
      assert.equal(rows[0].result, "reserved")
      return []
    }],
    simulation_receipts: ["$1, $2, $3, $4", [...aiProject, lost.contractId], async connection => {
      const conversation = randomUUID()
      const simulation = randomUUID()
      const params = [...aiProject, lost.contractId, conversation]
      const { rows } = await connection.query(`
        SELECT crossclause.save_ai_policy($1, 0, true, 'openai', ARRAY['review'], ARRAY[$2::uuid],
          ARRAY['question','document','history'], 1024, 30, 100, 10) AS saved`, aiProject)
      assert(rows[0].saved)
      await connection.query(`INSERT INTO crossclause.document_conversation
        (organisation_id, project_id, contract_id, conversation_id, name) VALUES ($1, $2, $3, $4, 'Dispute')`, params)
      await connection.query(`INSERT INTO crossclause.dispute_simulation
        (organisation_id, project_id, contract_id, conversation_id, simulation_id, revision, state)
        SELECT $1, $2, $3, $4, $5::uuid, head_revision, jsonb_build_object('id', $5::uuid, 'revision', head_revision,
          'version', 1, 'setup', '{}'::jsonb, 'charges', '[]'::jsonb, 'statements', '[]'::jsonb)
        FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)`, [...params, simulation])
      const reservation = await connection.query(`SELECT crossclause.reserve_ai_run($1, $2, $3, 1, 'openai', 'review',
        ARRAY['question','document'], 32, 30, 10, $4, created_at, 'gpt-6.3-astra', 100) AS outcome
        FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $4)`, [...aiRun, lost.contractId])
      assert.equal(reservation.rows[0].outcome, "reserved")
      await connection.query(`UPDATE crossclause.dispute_simulation SET state = jsonb_set(state, '{charges}', $2::jsonb)
        WHERE simulation_id = $1`, [simulation, JSON.stringify([{ id: aiRun[2], status: "pending" }])])
      const settled = await connection.query(`SELECT crossclause.settle_ai_run($1, $2, $3, 7, 'gpt-6.3-astra', 10, 5) AS done`, aiRun)
      assert(settled.rows[0].done)
      return [conversation]
    }],
    can_include_company_bank_details: ["$1", [organisationId]],
    can_read_current_company_bank_details: ["$1", [organisationId]],
    read_current_company_bank_details: ["$1", [organisationId]],
    list_organisation_members: ["$1", [organisationId]],
    list_project_access: ["$1, $2", [organisationId, kept.projectId]],
    change_company_bank_access: ["$1, $2, $3, 0, true, $4, 'view'", [organisationId, twin, joined, randomUUID()]],
    change_company_bank_view: ["$1, $2, $3, 0, true, $4", [organisationId, twin, joined, randomUUID()]],
    change_organisation_member_role: ["$1, $2, $3, 0, 'reader', $4", [organisationId, twin, joined, randomUUID()]],
    change_project_client_link: ["$1, $2, $3, $4, NULL", [organisationId, lost.projectId, spare, randomUUID()]],
    offer_organisation_ownership: ["$1, $2, $3, 0, $4", [organisationId, twin, joined, randomUUID()]],
    decide_organisation_ownership: ["$1, $2, 'withdrawn', $3", [organisationId, offer, randomUUID()], async connection => {
      const { rows } = await connection.query("SELECT crossclause.offer_organisation_ownership($1, $2, $3, 0, $4) AS done", [organisationId, twin, joined, offer])
      assert(rows[0].done)
      return []
    }],
    revoke_organisation_member: ["$1, $2, $3, $4", [organisationId, twin, joined, randomUUID()]],
    restore_organisation_member: ["$1, $3, $2", [organisationId, randomUUID()], async connection => {
      const { rows } = await connection.query("SELECT crossclause.revoke_organisation_member($1, $2, $3, $4) AS done", [organisationId, twin, joined, randomUUID()])
      assert(rows[0].done)
      return [(await connection.query("SELECT max(event_id) AS id FROM crossclause.organisation_member_revocation")).rows[0].id]
    }],
    revoke_project_access: ["$1, $2, $3, $4", [organisationId, kept.projectId, twin, twinGrant.grantVersion]],
  }
  // These depend on a secret, a worker's lease or nobody's records, or are checked below.
  // AST-001 automation-postgres exercises the two worker-only functions with an actual lease.
  const others = ["claim_playbook_automation", "stop_playbook_automation",
    "claim_playbook_watch", "stop_playbook_watch", "claim_agent_schedule", "stop_schedule_ticket",
    "claim_background_task", "stop_background_ticket", "claim_integrity_run", "claim_integrity_run_versions", "create_isolated_organisation", "discussion_colleagues",
    "finish_integrity_run", "invitation_allows_signup", "redeem_project_invitation", "visible_organisations"]
  const { rows: privileged } = await admin.query(`
    SELECT DISTINCT proname::text AS name FROM pg_proc WHERE pronamespace = 'crossclause'::regnamespace AND prosecdef
      AND has_function_privilege('crossclause_app', oid, 'EXECUTE')`)
  assert.deepEqual(privileged.map(item => item.name).sort(), [...Object.keys(calls), ...others].sort())
  const granted = ({ rows }) => rows.length > 0 && ![false, "unavailable"].includes(Object.values(rows[0])[0])
  const answers = []
  for (const [name, [parameters, values, prepare]] of Object.entries(calls)) {
    for (const [person, id] of [["owner", actorId], ["revoked", people.revoked.id], ["outsider", people.outsider.id]]) {
      const allowed = await attempt(actorId, organisationId, async connection => {
        // The owner prepares valid arguments, so a refusal is about the caller.
        const prepared = await prepare?.(connection) ?? []
        await become(connection, id, organisationId)
        const result = await connection.query(`SELECT * FROM crossclause.${name}(${parameters})`, [...values, ...prepared])
        if (name === "reserve_ai_run") {
          assert.equal(result.rows[0].reserve_ai_run, person === "owner" ? "reserved" : "denied")
          return result.rows[0].reserve_ai_run === "reserved"
        }
        return granted(result)
      })
      if (allowed !== (person === "owner")) answers.push(`${name} ${person} ${allowed}`)
    }
  }
  assert.deepEqual(answers, [])
  const colleagues = (person, project) => attempt(person, organisationId, async connection =>
    (await connection.query("SELECT * FROM crossclause.discussion_colleagues($1, $2)", [organisationId, project])).rowCount)
  assert.equal(await colleagues(people.revoked.id, kept.projectId), 2)
  assert.equal(await colleagues(people.revoked.id, lost.projectId), 0)
  assert.equal(await colleagues(people.outsider.id, kept.projectId), 0)
  for (const parameters of ["", "true"]) {
    const visible = person => attempt(person, organisationId, async connection =>
      (await connection.query(`SELECT id FROM crossclause.visible_organisations(${parameters})`)).rows.map(item => item.id))
    assert.deepEqual(await visible(people.revoked.id), [organisationId])
    assert.deepEqual(await visible(people.outsider.id), [elsewhere.organisationId])
  }

  // Someone removed from the organisation is an outsider from the next request.
  const { page: removed } = people.twin
  assert.match(await text(removed, ""), /Quillon/)
  const member = (await listOrganisationMembers(pool, kept)).find(person => person.id === twin)
  assert(await revokeOrganisationMember(pool, kept, { accountId: twin, version: member.version, requestId: randomUUID() }))
  await each(async target => {
    const after = await visit(removed, target, { projectId: kept.projectId, contractId: kept.contractId })
    const missing = await visit(removed, target, { organisationId: randomUUID() })
    check(after.status === missing.status && after.status >= 400 && !/Quillon|Zephyrine/.test(after.text), target, `removed ${after.status} ${missing.status}`)
  })
  assert.deepEqual(failures, [])
  for (const item of readable.filter(item => item.columns.includes("organisation_id"))) {
    if (await count(twin, organisationId, item, ["organisation_id", organisationId])) exposed.push(item.name + " after removal")
  }
  assert.deepEqual(exposed, [])
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
