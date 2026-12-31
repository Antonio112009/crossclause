// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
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
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Exhibition"))
  assert(await createContract(pool, scope, "Exhibition agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const plan = chat.locator("[data-review-plan]")
  const answer = chat.locator("[data-plan-answer]")
  const selected = () => plan.locator("[data-plan-step]:checked").evaluateAll(nodes => nodes.map(node => node.dataset.planStep))
  const pence = async selector => {
    const amount = await plan.locator(selector).getAttribute("data-pence")
    assert.match(amount, /^\d+$/)
    return Number(amount)
  }
  async function start() {
    await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill("Review the agreement")
    await chat.locator("[data-plan-open]").click()
    await plan.locator('[data-plan-step="integrity"]').uncheck()
  }
  async function verifyAnswer() {
    await answer.locator('[data-plan-result="attack"]').waitFor()
    assert.equal(await answer.count(), 1)
    assert.deepEqual(await answer.locator("[data-plan-result]").evaluateAll(nodes => nodes.map(node => node.dataset.planResult)),
      ["review", "scenarios", "attack"])
    const sent = requests()
    assert.equal(sent.length, 2)
    assert(!JSON.parse(sent[0].input).attack)
    assert(JSON.parse(sent[1].input).attack)
    assert(!sent[1].input.includes(summaries.review))
  }

  await start()
  await plan.getByRole("button", { name: "Move Consistency review up", exact: true }).click()
  assert.deepEqual(await selected(), ["review", "scenarios"])
  await plan.locator("[data-plan-preview]").click()
  const initial = await pence("[data-plan-total]")
  await plan.locator("[data-plan-pause]").check()
  assert.equal(requests().length, 0)
  await plan.locator("[data-plan-run]").click()
  const add = plan.locator('[data-plan-add="attack"]')
  await add.waitFor()
  await plan.getByText(/conflicting terms/i).first().waitFor()
  const first = await readAiPolicy(pool, scope)
  assert(first.spentPence > 0 && first.spentPence <= initial)
  assert.equal(requests().length, 1)
  await plan.locator('[data-plan-estimate="attack"]').click()
  await plan.locator('[data-plan-estimated="attack"]').waitFor()
  assert.equal(requests().length, 1)
  await add.click()
  await plan.locator('[data-plan-step="attack"]').waitFor()
  assert.deepEqual(await selected(), ["scenarios", "attack"])
  assert.equal(await plan.locator('[data-plan-step="review"]').count(), 0)
  await plan.locator("[data-plan-preview]").click()
  const extra = await pence("[data-plan-total]")
  assert(extra > 0)
  assert.equal(await pence('[data-plan-price="scenarios"]'), 0)
  assert.equal(await pence('[data-plan-price="attack"]'), extra)
  assert.equal(await pence("[data-plan-overall]"), first.spentPence + extra)
  assert.equal(await pence("[data-plan-delta]"), extra)
  assert.equal(requests().length, 1)
  await plan.locator("[data-plan-run]").click()
  await verifyAnswer()
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > first.spentPence && charged.spentPence <= first.spentPence + extra)
  assert.equal(charged.reservedPence, 0)
  await page.reload()
  await verifyAnswer()

  // A recommendation after the last step is still optional.
  await start()
  await plan.locator('[data-plan-step="scenarios"]').uncheck()
  assert.deepEqual(await selected(), ["review"])
  await plan.locator("[data-plan-preview]").click()
  await plan.locator("[data-plan-next]").click()
  const latest = answer.nth(1)
  const offer = latest.locator('[data-plan-add="attack"]')
  await offer.waitFor()
  assert.equal(requests().length, 3)
  const before = await readAiPolicy(pool, scope)
  await latest.locator("[data-plan-dismiss]").click()
  await offer.waitFor({ state: "hidden" })
  assert.equal(await latest.locator("[data-plan-result]").count(), 1)
  assert.equal(requests().length, 3)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, before.spentPence)
  // A deliberate second opinion requires a separate preview and explicit approval.
  await latest.locator("[data-plan-revise]").click()
  await plan.locator("[data-plan-advise]").click()
  const approve = plan.locator("[data-plan-approve-advice]")
  await approve.waitFor()
  assert.equal(requests().length, 3)
  await approve.click()
  await plan.getByText("Test how the other party could challenge the obligations.", { exact: true }).waitFor()
  assert.deepEqual(await selected(), ["attack"])
  assert.equal(requests().length, 4)
  const advice = JSON.parse(requests()[3].input)
  assert.deepEqual(advice.progress.completed, [{ kind: "review", findings: 1, high: 1, contradictions: 1 }])
  assert(!advice.tools.review)
  assert(!requests()[3].input.includes(summaries.review))
  await plan.locator("[data-plan-preview]").click()
  await plan.locator("[data-plan-overall]").waitFor()
  assert.equal(requests().length, 4)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
