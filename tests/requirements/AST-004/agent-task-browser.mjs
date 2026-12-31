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
import { agreement, journal } from "../REV-004/agreement-review-fixture.mjs"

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
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const pane = chat.locator("[data-agent-task]")
  const preview = pane.locator("[data-task-price]")
  const confirm = pane.locator("[data-task-confirm]")
  const outcome = chat.locator("[data-task-outcome]")
  const goal = "Fix conflicting deadlines. Final invoices are payable within 14 days of receipt."
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(goal)
  await chat.getByRole("button", { name: "Resolve conflicts", exact: true }).click()
  assert.equal(await pane.locator("[data-task-goal]").inputValue(), goal)
  await preview.click()
  await confirm.waitFor()
  assert.equal(requests().length, 0)
  assert.match(await pane.locator("[data-task-cost]").innerText(), /£/)
  await confirm.click()
  const inspect = chat.locator("[data-task-inspect]")
  await inspect.waitFor()
  assert.equal(requests().length, 1)
  await inspect.click()
  assert.equal(await pane.locator("[data-task-edit]").count(), 2)
  await pane.locator('[data-proposal-impact="ready"]').waitFor()
  await preview.click()
  await confirm.waitFor()
  const proposed = await pane.locator(".plan-call pre").last().textContent()
  const payload = JSON.parse(proposed)
  assert.deepEqual(payload.agreement.map(item => item.text), agreement.map(item => item.text.replace(/(30|21) days/, "14 days")))
  assert(!proposed.includes(goal))
  assert(!payload.previous)
  await pane.getByRole("button", { name: "Back to chat", exact: true }).first().click()
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.equal(requests().length, 1)
  await inspect.click()
  await preview.click()
  await confirm.click()
  await outcome.waitFor()
  assert.equal(requests().length, 2)
  assert.equal(requests()[1].payload.input, proposed)
  assert.match(requests()[1].payload.instructions, /Drafting is disabled/)
  assert.match(await outcome.innerText(), /Revision 3 rechecked/)
  assert.match(await outcome.innerText(), /original clauses · 0.*Other findings · 1/)
  const checked = await readContract(pool, scope)
  assert.equal(checked.revision, 3)
  for (const [i, id] of order.entries()) {
    assert.equal(checked.draft.clauses[id].content[0].content[0].text, payload.agreement[i].text)
  }
  await page.reload()
  await outcome.waitFor()
  assert.equal(await chat.locator("[data-task-retry]").count(), 0)
  assert.equal(await chat.locator("[data-task-inspect]").count(), 0)
  await chat.locator("[data-task-clarify]").last().click()
  const clarification = pane.locator("[data-task-goal]")
  assert.equal(await clarification.inputValue(), "")
  await clarification.fill("21 days")
  await pane.getByText(/Which obligation/).waitFor()
  assert(await preview.isDisabled())
  await clarification.fill("Pay the final invoice within 21 days.")
  assert(await preview.isEnabled())
  assert.equal(requests().length, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
