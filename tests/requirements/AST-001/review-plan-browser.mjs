// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { advice, agreement, goal, journal, summaries } from "./review-plan-fixture.mjs"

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
  const note = "Private notes on the client's credit history"
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: note }))
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat"
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const plan = chat.locator("[data-review-plan]")
  const quote = plan.locator("[data-plan-quote]")
  const step = kind => plan.locator('[data-plan-step="' + kind + '"]')
  const answer = chat.locator("[data-plan-answer]")
  const pence = async locator => {
    const value = await locator.getAttribute("data-pence")
    assert.match(value, /^\d+$/)
    return Number(value)
  }
  async function start(text) {
    await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(text)
    await chat.locator("[data-plan-open]").click()
    assert.equal(await plan.locator("[data-plan-goal]").inputValue(), text)
  }
  async function preview() {
    await plan.locator("[data-plan-preview]").click()
    await quote.waitFor()
    return pence(quote.locator("[data-plan-total]"))
  }
  async function checkAnswer() {
    await answer.waitFor()
    assert(await answer.evaluate(node => Boolean(node.closest('li[data-author="assistant"]'))))
    for (const [kind, text] of Object.entries(summaries)) {
      const result = answer.locator('[data-plan-result="' + kind + '"]')
      await result.waitFor()
      if (!await result.evaluate(node => node.open)) await result.locator("summary").first().click()
      await result.getByText(text, { exact: true }).first().waitFor()
    }
    assert.equal(await answer.count(), 1)
  }
  await page.goto(contract)
  await start(goal)
  assert(await step("review").isChecked() && await step("attack").isChecked())
  // A stop before any approval must still allow a new, explicit preview.
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide"))
    window.dispatchEvent(new PageTransitionEvent("pageshow"))
  })
  await plan.locator("[data-plan-advise]").click()
  const approveAdvice = plan.locator("[data-plan-approve-advice]")
  await approveAdvice.waitFor()
  assert.deepEqual(requests(), [])
  await approveAdvice.click()
  await plan.getByText(advice[0].reason, { exact: false }).first().waitFor()
  const [advisory] = requests()
  assert.equal(JSON.parse(advisory.input).goal, goal)
  for (const clause of agreement) assert(!advisory.input.includes(clause.text))
  const planning = await readAiPolicy(pool, scope)
  assert(planning.spentPence > 0 && planning.reservedPence === 0)

  await step("integrity").uncheck()
  await step("scenarios").uncheck()
  const total = await preview()
  const review = await pence(quote.locator('[data-plan-price="review"]'))
  const attack = await pence(quote.locator('[data-plan-price="attack"]'))
  assert(review > 0 && attack > 0)
  assert.equal(total, review + attack)
  assert.equal(requests().length, 1)
  await plan.locator("[data-plan-run]").click()
  await checkAnswer()
  const sent = requests()
  assert.equal(sent.length, 3)
  const [consistency, challenge] = sent.slice(1).map(body => JSON.parse(body.input))
  assert.equal(consistency.question, goal)
  assert.equal(challenge.question, goal)
  assert.deepEqual(consistency.agreement, agreement)
  assert(!consistency.attack)
  assert.equal(consistency.protectedParty, "Supplier")
  assert.deepEqual(challenge.agreement, agreement)
  assert.deepEqual(challenge.attack, { profile: "difficult", protectedParty: "Supplier", opponent: "Client" })
  assert(!JSON.stringify(challenge).includes(summaries.review))
  assert(!JSON.stringify(sent).includes(note))
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > planning.spentPence && charged.spentPence <= planning.spentPence + total)
  assert.equal(charged.reservedPence, 0)
  await page.reload()
  await checkAnswer()
  assert.deepEqual(requests(), sent)

  // Deliver the real server action result at a controlled boundary. Queue
  // Stop on the next browser task to catch the gap between receipt and paint.
  let stopped = charged
  for (const timing of ["after", "before", "arrival", "lost"]) {
    const count = await answer.count()
    const calls = requests().length
    await start(goal)
    await step("integrity").uncheck()
    await step("scenarios").uncheck()
    assert.equal(await preview(), total)
    if (timing !== "after") await page.evaluate(timing => {
      const original = window.fetch
      window.fetch = async (...args) => {
        const response = await original(...args)
        if (!String(args[1]?.body).includes('"index":0')) return response
        window.fetch = original
        const bytes = await response.arrayBuffer()
        const stop = () => document.querySelector("[data-plan-stop]").click()
        if (timing === "arrival") {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => {
            channel.port1.close()
            channel.port2.close()
            stop()
          }
          channel.port2.postMessage(null)
        } else {
          stop()
          if (timing === "lost") throw new Error("Synthetic lost response")
        }
        return new Response(bytes, response)
      }
    }, timing)
    const next = plan.locator("[data-plan-next]")
    await next.click()
    if (timing === "after") {
      await plan.locator("[data-plan-stop]").waitFor()
      await next.waitFor()
      await plan.locator("[data-plan-stop]").click()
    }
    if (timing === "lost") {
      await plan.getByRole("alert").filter({ hasText: /final charge is unknown/i }).waitFor()
      await page.reload()
    }
    await answer.nth(count).waitFor()
    assert.equal(await answer.count(), count + 1)
    assert.equal(requests().length, calls + 1)
    assert(!JSON.parse(requests().at(-1).input).attack)
    const before = stopped
    stopped = await readAiPolicy(pool, scope)
    assert(stopped.spentPence > before.spentPence && stopped.spentPence <= before.spentPence + review)
    assert.equal(stopped.reservedPence, 0)
  }

  // With model permission removed, the same entry point can still run both local checks.
  assert(await saveAiPolicy(pool, scope, stopped.version, disabledAiPolicy()))
  await page.reload()
  await start("Check the structure and scenarios")
  for (const kind of ["review", "attack"]) assert(!await step(kind).count() || await step(kind).isDisabled())
  await step("integrity").check()
  await step("scenarios").check()
  assert.equal(await preview(), 0)
  await plan.locator("[data-plan-run]").click()
  for (const kind of ["integrity", "scenarios"]) await answer.last().locator('[data-plan-result="' + kind + '"]').waitFor()
  // A cited local result stays reachable inside its collapsed review step.
  await chat.getByRole("button", { name: "Search this conversation" }).click()
  const find = chat.getByRole("searchbox")
  await find.fill("Revision 2")
  const link = answer.locator("[data-plan-result] [data-search-citation]").last()
  await link.waitFor({ state: "attached" })
  assert(!await link.isVisible())
  await find.press("Shift+Enter")
  assert(await link.evaluate(node => document.activeElement === node && node.closest("details").open))
  await link.press("Escape")
  await find.press("Escape")
  assert.equal(await answer.count(), 6)
  assert.equal(requests().length, 7)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, stopped.spentPence)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
