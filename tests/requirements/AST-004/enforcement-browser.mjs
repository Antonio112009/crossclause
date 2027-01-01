// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { clauses, criteria, journal, proposal, revised } from "./enforcement-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Freight"))
  assert(await createContract(pool, scope, "Freight agreement"))
  const order = clauses.map(() => "clause-" + randomUUID())
  const blocks = Object.fromEntries(clauses.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  const change = { requestId: randomUUID(), base: 1, draft: { order, clauses: blocks } }
  assert.equal((await saveContract(pool, scope, change)).revision, 2)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat"
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const book = name => chat.locator("[data-playbook-" + name + "]")
  const ai = name => page.locator("[data-pi-" + name + "]")
  const pe = name => page.locator("[data-pe-" + name + "]")
  const local = "Private dispatch reminder"
  const name = "Supplier deadlines"
  async function library() {
    if (page.url() === contract) await page.reload()
    else await page.goto(contract)
    await chat.locator("[data-plan-open]").click()
    await chat.locator("[data-playbooks-open]").click()
    await book("new").waitFor()
  }
  async function disclosure() {
    const call = page.locator(".plan-call").last()
    await call.waitFor()
    assert.match(await call.innerText(), /https:\/\/api\.openai\.com/)
    const [instructions, input] = await call.locator("pre").allTextContents()
    assert(instructions && input)
    assert(!input.includes(local))
    return { instructions, input }
  }
  let spent = 0
  const charges = []
  async function confirm(index, price, button, outcome) {
    const ceiling = Number(await price.getAttribute("data-pence"))
    assert(ceiling > 0)
    const preview = await disclosure()
    assert.equal(requests().length, index)
    await button.click()
    await outcome.waitFor()
    const sent = requests()
    assert.equal(sent.length, index + 1)
    assert.equal(sent[index].instructions, preview.instructions)
    assert.equal(sent[index].input, preview.input)
    const ledger = await readAiPolicy(pool, scope)
    assert(ledger.spentPence > spent && ledger.spentPence <= spent + ceiling)
    assert.equal(ledger.reservedPence, 0)
    charges.push({ max_pence: ceiling, actual_pence: ledger.spentPence - spent })
    spent = ledger.spentPence
    return JSON.parse(preview.input)
  }

  await library()
  await book("new").click()
  await book("name").fill(name)
  for (const text of criteria) {
    await chat.getByRole("button", { name: "Add a requirement", exact: true }).click()
    await ai("criterion").last().fill(text)
  }
  await book("add-rule").click()
  await book("rule-name").fill(local)
  await book("rule-phrase").fill(local)
  await book("save").click()
  await book("detail").waitFor()
  await pe("watch").click()
  // A zero ceiling still reveals the sample, without authorising a paid call.
  await pe("watch-preview").click()
  await pe("enable").waitFor()
  assert(await pe("enable").isDisabled())
  await chat.getByRole("button", { name: "Change limits", exact: true }).click()
  await pe("cap").fill("100")
  await pe("watch-preview").click()
  await pe("enable").waitFor()
  const sample = await disclosure()
  assert.deepEqual(JSON.parse(sample.input), { criteria, role: "supplier", clauses })
  await pe("enable").click()
  await pe("monitor").waitFor()
  assert.deepEqual(requests(), [])
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)

  // Retrieve the standing rule after reload without triggering it.
  await library()
  await pe("monitor").waitFor()
  await book("item").filter({ hasText: name }).click()
  await ai("assess").click()
  const assessment = await confirm(0, ai("price"), ai("approve"), pe("select").first())
  assert.deepEqual(assessment, JSON.parse(sample.input))
  assert.equal(await pe("select").count(), 2)
  assert(await pe("select").first().isChecked())
  await pe("select").last().uncheck()
  await pe("repair").click()
  const repair = await confirm(1, pe("price"), pe("approve"), pe("edit").first())
  assert.deepEqual(repair.criteria, [{ criterion: 1, text: criteria[0] }])
  assert(!JSON.stringify(repair).includes(criteria[1]))
  assert.deepEqual(repair.clauses, clauses)
  assert.equal(await pe("edit").count(), 2)
  for (const edit of proposal.edits) {
    const row = pe("edit").filter({ hasText: edit.original })
    const text = await row.textContent()
    for (const part of [edit.replacement, edit.reason, edit.expectedEffect]) assert(text.includes(part))
  }
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.match(await chat.locator(".pi-panel footer").innerText(), /2 edits across 2 clauses/)
  assert(!await pe("replay").isChecked())
  await pe("replay").check()
  const checked = await confirm(2, pe("price"), pe("accept"), pe("saved"))
  assert.deepEqual(checked, { criteria, role: "supplier", clauses: revised })
  await pe("change").first().waitFor()
  assert.equal(await pe("change").count(), criteria.length)
  await page.locator('[data-pi-finding="supported"]').waitFor()
  await page.locator('[data-pi-finding="missing"]').waitFor()
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 3)
  assert.deepEqual(saved.draft.order, order)
  for (const [i, id] of order.entries()) {
    const text = saved.draft.clauses[id].content[0].content.map(node => node.text).join("")
    assert.equal(text, revised[i].text)
  }
  await library()
  await pe("monitor").waitFor()
  // The separately approved replay must not queue another paid assessment for this revision.
  const watch = await withOrganisationRead(pool, scope, client => client.query(
    `SELECT enabled, remaining = runs AS unused, due_at IS NULL AND ticket IS NULL AS idle
       FROM crossclause.playbook_watch WHERE contract_id = $1`,
    [scope.contractId],
  ))
  assert.deepEqual(watch.rows, [{ enabled: true, unused: true, idle: true }])
  assert.equal(requests().length, 3)
  const billed = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT max_pence, actual_pence FROM crossclause.ai_budget_reservation WHERE project_id = $1 ORDER BY reserved_at",
    [scope.projectId],
  ))
  assert.deepEqual(billed.rows, charges)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, spent)
  // Leave the editor entirely. The running web worker, with no page or
  // author request, assesses the next save. Advance just the due timestamp.
  await page.goto("about:blank")
  const draft = structuredClone(saved.draft)
  draft.clauses[order[0]].content[0].content[0].text = clauses[0].text
  assert.equal((await saveContract(pool, scope, { base: 3, requestId: randomUUID(), draft })).revision, 4)
  const queued = await withOrganisationWrite(pool, scope, client => client.query(
    "UPDATE crossclause.playbook_watch SET due_at = clock_timestamp() WHERE next_revision = 4 AND enabled"))
  assert.equal(queued.rowCount, 1)
  let state
  for (let i = 0; i < 80; i++) {
    const result = await withOrganisationRead(pool, scope, client => client.query(
      "SELECT outcome, enabled, remaining, last_revision FROM crossclause.playbook_watch"))
    state = result.rows[0]
    if (!state.enabled) break
    await new Promise(resolve => setTimeout(resolve, 120))
  }
  assert.deepEqual(state, { outcome: "exhausted", enabled: false, remaining: 0, last_revision: 4 })
  assert.equal(requests().length, 4)
  assert.equal(JSON.parse(requests()[3].input).clauses[0].text, clauses[0].text)
  await library()
  await pe("results").click()
  await pe("select").first().waitFor()
  assert.equal(await pe("select").count(), 2)
  assert.equal(requests().length, 4)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
