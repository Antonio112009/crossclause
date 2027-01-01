// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWorkspaceNotifications, unreadAgentAlerts } from "../../../src/server/workspace-notifications.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { extension, invoice, issue, journal, requirement } from "./pb-overview-fixture.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const browser = await chromium.launch()

async function until(description, ready) {
  const deadline = Date.now() + 15_000
  while (!await ready()) {
    if (Date.now() >= deadline) assert.fail(description)
    await delay(100)
  }
}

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
  const workspace = page.url()
  const projectId = randomUUID()
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1), projectId }
  const sample = { ...scope, contractId: randomUUID() }
  const future = { ...scope, contractId: randomUUID() }
  const book = randomUUID()
  const save = async (target, text) => {
    const { draft, revision: base } = await readContract(pool, target)
    const clause = draft.clauses[draft.order[0]]
    clause.attrs = { title: "Invoices" }
    clause.content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    assert.equal((await saveContract(pool, target, { requestId: randomUUID(), base, draft })).revision, base + 1)
  }
  assert(await createProject(pool, scope, projectId, "Services"))
  assert(await createContract(pool, sample, "Pricing example"))
  await save(sample, invoice)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review"], projectIds: [projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  // The disposable server in scripts/test-browser.sh reads the same synthetic key.
  const secret = "browser-fixture-secret-with-a-long-random-enough-test-value"
  const result = await managePlaybooks(pool, sample, secret, {
    action: "save", id: book, version: 0, input: {
      name: "Invoice policy", goal: "Check payment terms.", clientId: null, contractType: "", role: "supplier",
      profile: "nonPayment", steps: ["review"], pause: "each", criteria: [requirement],
      rules: [{ name: "Local only", mode: "forbidden", phrase: "30 days", severity: "medium" }],
    },
  })
  assert.equal(result.status, "ok")
  const dashboard = workspace + "/playbooks?book=" + book
  const control = name => page.locator("[data-pa-" + name + "]")
  const rule = page.locator('[data-pa-rule="' + projectId + '"]')
  const open = async () => {
    await page.goto(dashboard)
    await page.locator("[data-pd-ready]").waitFor()
    await control("open").click()
    await control("ready").waitFor()
  }
  const queue = () => withOrganisationRead(pool, scope, async client =>
    (await client.query("SELECT contract_id, revision FROM crossclause.playbook_queue")).rows)
  const grant = () => withOrganisationRead(pool, scope, async client =>
    (await client.query(`
      SELECT enabled, runs, remaining, run_pence, spent_pence::int AS spent, outcome
      FROM crossclause.playbook_automation WHERE project_id = $1 AND playbook_id = $2
    `, [projectId, book])).rows[0])
  const notices = () => listWorkspaceNotifications(pool, scope, { type: "playbook-risk", priority: "attention", projectId })
  await open()
  await control("project").selectOption(projectId)
  await control("sample").selectOption(projectId + "/" + sample.contractId)
  await control("runs").selectOption("5")
  await control("cap").fill("100")
  await control("preview").click()
  await control("enable").waitFor()
  const request = page.locator(".plan-call")
  assert.match(await request.textContent(), /https:\/\/api\.openai\.com/)
  const expected = text => ({ criteria: [requirement], role: "supplier", clauses: [{ clause: "1", heading: "Invoices", text }] })
  assert.deepEqual(JSON.parse(await request.locator("pre").last().textContent()), expected(invoice))
  await control("enable").click()
  await rule.waitFor()
  await control("disable").waitFor()
  assert.deepEqual(await grant(), { enabled: true, runs: 5, remaining: 5, run_pence: 100, spent: 0, outcome: "waiting" })
  assert.deepEqual(calls(), [])
  assert.deepEqual(await queue(), [])
  assert.equal((await readAiPolicy(pool, scope)).reservedPence, 0)

  // No application page is open. Move only the quiet period forward and
  // let the real web worker pick up the new agreement's latest wording.
  await page.goto("about:blank")
  assert(await createContract(pool, future, "New services agreement"))
  assert.deepEqual(await queue(), [{ contract_id: future.contractId, revision: 1 }])
  await save(future, invoice)
  await save(future, extension)
  assert.deepEqual(await queue(), [{ contract_id: future.contractId, revision: 3 }])
  assert.deepEqual(calls(), [])
  const due = await withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.playbook_queue SET due_at = clock_timestamp()
    WHERE project_id = $1 AND contract_id = $2 AND playbook_id = $3 AND revision = 3
  `, [projectId, future.contractId, book]))
  assert.equal(due.rowCount, 1)
  await until("The worker did not publish a high-risk alert", async () => (await notices()).unread === 1)
  const { notifications } = await notices()
  assert.equal(notifications.length, 1)
  const [notice] = notifications
  assert.equal(notice.subjectId, book)
  assert.equal(notice.contractId, future.contractId)
  assert.deepEqual(notice.playbook, { revision: 3, count: 1 })
  assert(!JSON.stringify(notice).includes(extension))
  assert.equal(await unreadAgentAlerts(pool, scope), 1)
  assert.deepEqual(calls().map(call => JSON.parse(call.input)), [expected(extension)])
  const policy = await readAiPolicy(pool, scope)
  assert(policy.spentPence > 0 && policy.spentPence <= 100)
  assert.equal(policy.reservedPence, 0)
  await until("The worker did not release the lease", async () => (await grant()).outcome === "completed")
  assert.deepEqual(await grant(), { enabled: true, runs: 5, remaining: 4, run_pence: 100, spent: policy.spentPence,
    outcome: "completed" })

  await page.goto(workspace + "/notifications?priority=attention&type=playbook-risk")
  await page.getByText(/one high risk in revision 3/).waitFor()
  await page.getByRole("button", { name: "Mark read", exact: true }).click()
  await page.getByRole("status").filter({ hasText: /^0 unread$/ }).waitFor()
  assert.equal(await unreadAgentAlerts(pool, scope), 0)
  await page.getByRole("button", { name: "Mark unread", exact: true }).click()
  await page.getByRole("status").filter({ hasText: /^1 unread$/ }).waitFor()
  await page.getByRole("button", { name: "Mark all read", exact: true }).click()
  await page.getByRole("status").filter({ hasText: /^0 unread$/ }).waitFor()
  assert.equal(await unreadAgentAlerts(pool, scope), 0)
  await page.getByRole("link", { name: "Review playbook findings", exact: true }).click()
  await page.waitForURL(dashboard + "&project=" + projectId + "&agreement=" + future.contractId)
  const findings = await page.locator("[data-pd-findings]").textContent()
  assert(findings.includes(issue) && findings.includes(extension))
  assert.match(await control("local").innerText(), /Local only/)
  assert.equal((await readContract(pool, future)).revision, 3)

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.locator("html[lang=ru]").waitFor()
  await page.setViewportSize({ width: 834, height: 1112 })
  await open()
  await rule.waitFor()
  assert.match(await control("disable").innerText(), /[а-я]/iu)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await control("disable").click()
  await until("The rule remained enabled", async () => (await grant()).enabled === false)
  await control("back").click()
  await page.locator("[data-pd-ready]").waitFor()
  await save(future, invoice)
  assert.deepEqual(await queue(), [])
  assert.deepEqual((await notices()).notifications, [])
  assert.equal(calls().length, 1)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
