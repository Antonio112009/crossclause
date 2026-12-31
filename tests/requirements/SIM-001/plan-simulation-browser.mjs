// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, assessment, journal, shared } from "../SIM-002/simulation-fixture.mjs"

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
  assert(await createProject(pool, scope, scope.projectId, "Contract checks"))
  assert(await createContract(pool, scope, "Delivery agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 32_768, retentionDays: 30, monthlyPence: 5000, runPence: 1000,
  }))
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const goal = "Simulate a dispute then check the structure"
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(goal)
  await chat.locator("[data-plan-open]").click()
  const plan = chat.locator("[data-review-plan]")
  const issue = plan.locator("[data-plan-issue]")
  assert.equal(await issue.inputValue(), goal)
  await issue.fill(shared.issue)
  assert.deepEqual(await plan.locator("[data-plan-step]:checked").evaluateAll(nodes =>
    nodes.map(node => node.dataset.planStep)), ["simulation", "integrity"])
  await plan.locator("[data-plan-preview]").click()
  const maximum = Number(await plan.locator("[data-plan-total]").getAttribute("data-pence"))
  assert(maximum > 0 && maximum <= 1000)
  assert.equal(Number(await plan.locator('[data-plan-price="simulation"]').getAttribute("data-pence")), maximum)
  await plan.locator("[data-plan-run]").click()
  let approved = 0
  for (const phase of ["1", "2", "arbiter"]) {
    const stage = plan.locator('[data-plan-simulation="' + phase + '"]')
    await stage.waitFor()
    const roles = phase === "arbiter" ? ["arbiter"] : ["claimant", "respondent"]
    assert.equal(requests().length, approved)
    assert.equal((await openDocumentConversations(pool, scope))[0].messages.length, 0)
    assert.equal(await stage.locator("[data-dispatch]").count(), roles.length)
    for (const role of roles) {
      const dispatch = stage.locator('[data-dispatch="' + role + '"]')
      await dispatch.locator("summary").click()
      const text = await dispatch.locator("[data-input]").innerText()
      assert.equal(JSON.parse(text).case.issue, shared.issue)
      assert(!text.includes(goal))
      assert.equal(JSON.parse(text).transcript.length, approved)
      assert(await dispatch.locator("[data-instructions]").innerText())
      await dispatch.locator("summary").click()
    }
    assert.equal(requests().length, approved)
    await stage.locator("[data-plan-approve-stage]").click()
    approved += roles.length
  }
  const answer = chat.locator("[data-plan-answer]")
  await answer.waitFor()
  assert.equal(await answer.count(), 1)
  assert.deepEqual(await answer.locator("[data-plan-result]").evaluateAll(nodes =>
    nodes.map(node => node.dataset.planResult)), ["simulation", "integrity"])
  const evidence = answer.locator('[data-plan-result="simulation"]')
  await evidence.locator("summary").first().click()
  assert((await evidence.innerText()).includes(assessment.reasoning))
  assert((await evidence.innerText()).includes(assessment.missing))
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > 0 && charged.spentPence <= maximum)
  assert.equal(charged.reservedPence, 0)
  assert.equal((await openDocumentConversations(pool, scope))[0].messages[1].plan.chargedPence, charged.spentPence)
  await page.reload()
  await answer.waitFor()
  assert.equal(await answer.locator("[data-plan-result]").count(), 2)
  assert.equal(requests().length, 5)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
