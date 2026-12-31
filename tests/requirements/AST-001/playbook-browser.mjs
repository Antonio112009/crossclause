// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readTaskCentre } from "../../../src/server/task-centre.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, journal, summaries } from "./review-plan-fixture.mjs"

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
  page.setDefaultTimeout(10_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  async function prepare(project, wording) {
    const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1),
      projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, project))
    assert(await createContract(pool, scope, project + " agreement"))
    const order = wording.map(() => "clause-" + randomUUID())
    const clauses = Object.fromEntries(wording.map(({ heading, text }, index) => [order[index], {
      type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    }]))
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
    return scope
  }
  const source = await prepare("Freight", [
    { heading: "Insurance", text: "The carrier must provide evidence of insurance." },
    { heading: "Terms", text: "The fee is due before collection." },
  ])
  const target = await prepare("Exhibition", agreement)
  assert(await saveAiPolicy(pool, source, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [source.projectId, target.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const plan = name => chat.locator("[data-plan-" + name + "]")
  const book = name => chat.locator("[data-playbook-" + name + "]")
  const library = chat.locator("[data-playbooks-open]")
  const url = scope => workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat"
  async function inspectClause() {
    const tabs = page.getByRole("tablist", { name: "Contract tools" })
    await tabs.getByRole("tab", { name: "Clause", exact: true }).click()
    await chat.waitFor({ state: "hidden" })
    await tabs.getByRole("tab", { name: "Chat", exact: true }).click()
    await chat.waitFor()
  }
  async function openPlan(text) {
    await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(text)
    await plan("open").click()
    assert.equal(await plan("goal").inputValue(), text)
  }
  const goal = "Review the agreement"
  const name = "Supplier safeguards"
  await page.goto(url(source))
  await openPlan(goal)
  await chat.locator('[data-plan-step="scenarios"]').uncheck()
  await library.click()
  await book("new").click()
  await book("name").fill(name)
  await book("pause").selectOption("each")
  for (const [label, mode, phrase] of [
    ["Insurance evidence", "required", "evidence of insurance"],
    ["Collection language", "forbidden", "SETTLE   THE invoice"],
  ]) {
    await book("add-rule").click()
    await book("rule-name").last().fill(label)
    await book("rule-kind").last().selectOption(mode)
    await book("rule-phrase").last().fill(phrase)
  }
  await inspectClause()
  assert.equal(await book("name").inputValue(), name)

  // Lose the first request before it reaches the server, then lose only the
  // reply to the retry. Reload must distinguish a draft from a committed save.
  for (const committed of [false, true]) {
    let intercepted = false
    async function loseSave(route) {
      const request = route.request()
      if (new URL(request.url()).origin !== origin || request.method() !== "POST" ||
          !request.headers()["next-action"] || !request.postData()?.includes(name)) return route.fallback()
      intercepted = true
      if (committed) assert((await route.fetch({ maxRedirects: 0 })).ok())
      await route.abort("connectionreset")
    }
    await page.route("**/*", loseSave)
    await book("save").click()
    await book("error").waitFor()
    await page.unroute("**/*", loseSave)
    assert(intercepted)
    await book("reload").click()
    await book("error").waitFor({ state: "hidden" })
    if (!committed) assert.equal(await book("name").inputValue(), name)
  }
  await book("detail").waitFor()
  assert((await book("detail").textContent()).includes(name))
  assert.deepEqual(requests(), [])

  await page.goto(url(target))
  await openPlan("Check the structure and scenarios")
  await library.click()
  await book("item").first().waitFor()
  assert.equal(await book("item").count(), 1)
  await book("item").filter({ hasText: name }).click()
  await book("apply").click()
  await book("active").waitFor()
  const flagged = chat.locator('[data-playbook-condition][data-flagged="true"]')
  assert.equal(await flagged.count(), 2)
  await inspectClause()
  await book("active").waitFor()
  assert.equal(await plan("goal").inputValue(), goal)
  assert.equal(await flagged.count(), 2)
  for (const label of ["Insurance evidence", "Collection language"]) assert.equal(await flagged.filter({ hasText: label }).count(), 1)
  const affected = await flagged.filter({ hasText: "Collection language" }).locator("small").textContent()
  for (const clause of agreement) assert(affected.includes(clause.heading))
  assert(await plan("preview").isDisabled())
  await book("ack").check()
  await plan("preview").click()
  const ceiling = Number(await plan("total").getAttribute("data-pence"))
  assert(ceiling > 0)
  assert.deepEqual(await plan("price").evaluateAll(rows => rows.map(row => row.dataset.planPrice)), ["integrity", "review"])
  assert.equal((await readTaskCentre(pool, target)).turns.length, 0)
  assert.deepEqual(requests(), [])
  for (const selector of ["[data-background-start]", "[data-schedule-open]"]) {
    const unattended = chat.locator(selector)
    assert(!await unattended.count() || await unattended.isDisabled())
  }
  await plan("run").click()
  await book("paused").waitFor()
  assert.equal(await book("paused").getAttribute("data-playbook-paused"), "each")
  const interim = await readTaskCentre(pool, target)
  assert.equal(interim.turns.length, 1)
  assert.equal(interim.turns[0].plan.stepIndex, 0)
  assert.equal(interim.calls.length, 0)
  assert.deepEqual(requests(), [])

  await plan("next").click()
  const result = plan("answer").locator('[data-plan-result="review"]')
  await result.waitFor()
  const { turns, calls } = await readTaskCentre(pool, target)
  assert.deepEqual(turns.map(turn => turn.contractId), [target.contractId, target.contractId])
  assert.deepEqual(turns.map(turn => turn.plan.stepIndex), [0, 1])
  assert.equal(turns[0].plan.id, turns[1].plan.id)
  assert.equal(turns[1].answer, summaries.review)
  assert.equal(calls.length, 1)
  const sent = requests()
  assert.equal(sent.length, 1)
  const input = JSON.parse(sent[0].input)
  assert.deepEqual(input.agreement, agreement)
  assert.equal(input.question, goal)
  for (const local of [name, "Insurance evidence", "Collection language", "evidence of insurance", "SETTLE   THE invoice"]) {
    assert(!JSON.stringify(sent).includes(local))
  }
  const ledger = await readAiPolicy(pool, target)
  assert(ledger.spentPence > 0 && ledger.spentPence <= ceiling)
  assert.equal(ledger.reservedPence, 0)
  assert.equal((await readContract(pool, target)).revision, 2)

  // A missing tool must not silently turn this into a local-only review.
  // Retiring the playbook does not remove the completed conversation.
  assert(await saveAiPolicy(pool, target, ledger.version, disabledAiPolicy()))
  await page.reload()
  await openPlan("Check the structure")
  await library.click()
  await book("item").filter({ hasText: name }).click()
  await book("unavailable").waitFor()
  assert(await book("apply").isDisabled())
  await book("delete").click()
  await book("confirm").click()
  await book("new").waitFor()
  assert.equal(await book("item").count(), 0)
  await page.reload()
  await result.waitFor()
  assert.equal(await plan("answer").count(), 1)
  assert.deepEqual(requests(), sent)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
