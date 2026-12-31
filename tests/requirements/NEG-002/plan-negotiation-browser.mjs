// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { advice, change, returned, terms } from "./advice.mjs"
import { journal } from "./plan-negotiation-fixture.mjs"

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
  assert(await createProject(pool, scope, scope.projectId, "Fictional commission"))
  assert(await createContract(pool, scope, "Payment terms"))
  const order = terms.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(order.map((id, index) => [id, {
    type: "doc", attrs: { title: ["Payment", "Liability", "Termination"][index] },
    content: [{ type: "paragraph", content: [{ type: "text", text: terms[index] }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).revision, 2)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const plan = chat.locator("[data-review-plan]")
  const step = kind => plan.locator('[data-plan-step="' + kind + '"]')
  const goal = "Check the structure and assess a counterproposal for a late invoice."
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(goal)
  await chat.locator("[data-plan-open]").click()
  await step("integrity").check()
  for (const kind of ["scenarios", "review", "attack", "research", "simulation", "memory"]) {
    if (await step(kind).count() && await step(kind).isChecked()) await step(kind).uncheck()
  }
  await step("negotiation").check()
  const preview = plan.locator("[data-plan-preview]")
  const confirmed = plan.locator("[data-plan-sent]")
  const incoming = plan.locator("[data-plan-incoming]")
  await plan.locator("[data-plan-negotiation-clause]").selectOption(order[0])
  await incoming.fill(terms[0])
  assert(await confirmed.isDisabled())
  await incoming.fill(returned.replace("45", "30"))
  await confirmed.check()
  await incoming.fill(returned)
  assert(!await confirmed.isChecked())
  assert(await preview.isDisabled())
  await confirmed.check()
  await preview.click()
  const quote = plan.locator("[data-plan-quote]")
  await quote.waitFor()
  assert((await quote.textContent()).includes(returned))
  const total = Number(await quote.locator("[data-plan-total]").getAttribute("data-pence"))
  assert(total > 0)
  assert.deepEqual(requests(), [])
  await plan.locator("[data-plan-run]").click()
  const answer = chat.locator("[data-plan-answer]")
  const details = answer.locator("[data-plan-negotiation-result]")
  await details.waitFor()
  const sensitive = [advice[0].ourRisk, advice[0].theirRisk, advice[0].counter, advice[0].replyReason, advice[0].question]
  for (const item of sensitive) assert((await details.textContent()).includes(item))
  const [sent] = requests()
  assert.equal(requests().length, 1)
  assert(!sent.input.includes(goal) && !sent.input.includes(scope.contractId))
  assert.deepEqual(JSON.parse(sent.input).changes, [{ item: 1, ...change }])
  const charges = await readAiPolicy(pool, scope)
  assert(charges.spentPence > 0 && charges.spentPence <= total && charges.reservedPence === 0)
  const history = JSON.stringify(await openDocumentConversations(pool, scope))
  for (const item of [returned, ...sensitive]) assert(!history.includes(item))
  await page.reload()
  await answer.locator('[data-plan-result="negotiation"]').waitFor()
  await answer.locator('[data-plan-result="integrity"]').waitFor()
  assert.equal(await details.count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual((await readClauseProposals(pool, scope, { clause: order[0] })).entries, [])
  assert.equal(requests().length, 1)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
