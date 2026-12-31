// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy } from "../../../src/server/ai-policy.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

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
  const text = "The supplier must hold insurance throughout the exhibition."
  const draft = { order: ["services"], clauses: {
    services: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const statement = "We may add insurance next month."
  const source = "Private memo number 763"
  const other = "Payroll is handled offshore."
  for (const text of [statement, other]) {
    const result = await manageMemory(pool, scope, {
      action: "remember", fact: { clientId: null, text, source, kind: "hypothetical" },
    })
    assert.equal(result.status, "memory")
  }
  const before = await readAiPolicy(pool, scope)
  assert.equal(before.policy.enabled, false)
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const plan = chat.locator("[data-review-plan]")
  await chat.locator("[data-plan-open]").click()
  const memory = plan.locator('[data-plan-step="memory"]')
  assert(!await memory.isChecked())
  await memory.check()
  const picker = plan.locator("[data-plan-memory]")
  const choices = picker.locator("[data-plan-fact]")
  await choices.first().waitFor()
  assert.equal(await choices.count(), 2)
  assert.equal(await picker.locator("input:checked").count(), 0)
  assert(!await picker.getByText(source).count())
  assert(await plan.locator("[data-plan-preview]").isDisabled())
  await picker.locator("label").filter({ hasText: statement }).locator("input").check()
  assert.equal(await picker.locator("input:checked").count(), 1)
  await plan.locator("[data-plan-preview]").click()
  assert.equal(await plan.locator("[data-plan-total]").getAttribute("data-pence"), "0")
  assert.equal(await plan.locator('[data-plan-price="memory"]').getAttribute("data-pence"), "0")
  await plan.locator("[data-plan-run]").click()

  const answer = chat.locator("[data-plan-answer]")
  const receipt = answer.locator('[data-plan-result="memory"]')
  async function inspect() {
    await receipt.waitFor()
    await receipt.locator("summary").click()
    assert.match(await receipt.innerText(), /Company facts checked · 1/)
    assert.match(await receipt.innerText(), /Possible matches · 1/)
    assert.match(await receipt.innerText(), /Hypothetical/)
    for (const privateText of [statement, source, other]) assert(!(await chat.textContent()).includes(privateText))
    assert.equal(await answer.count(), 1)
  }
  await inspect()
  await page.reload()
  await inspect()
  const after = await readAiPolicy(pool, scope)
  assert.equal(after.spentPence, before.spentPence)
  assert.equal(after.reservedPence, before.reservedPence)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
