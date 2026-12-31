// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, assessment, journal, position, routes, shared } from "./simulation-fixture.mjs"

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
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Launch campaign"))
  assert(await createContract(pool, scope, "Design services agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  const [session] = await openDocumentConversations(pool, scope)
  const privateNote = "Our settlement ceiling is confidential."
  const priorChat = "Private fallback if the invoice is challenged."
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: privateNote }))
  assert(await answerDocumentConversation(pool, scope, { id: randomUUID(), conversation: session.id, revision: 2, text: priorChat }))
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    routes: { defaultModel: routes.arbiter, overrides: {}, choices: [routes.claimant] },
    fields: ["question", "document", "history"], maxBytes: 32_768, retentionDays: 30, monthlyPence: 5000, runPence: 1000,
  }))

  const url = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(url)
  await page.getByTestId("canvas").getByText(agreement[0].text, { exact: true }).first().click()
  const dialog = page.getByRole("dialog", { name: "Dispute simulation", exact: true })
  const control = (role, name) => dialog.getByRole(role, { name, exact: true })
  const button = name => control("button", name)
  const field = name => control("textbox", name)
  const select = name => control("combobox", name)
  const run = dialog.locator("[data-simulation-run]")
  const preview = dialog.locator("[data-simulation-preview]")
  const result = run.locator("[data-assessment]")
  const sides = ["claimant", "respondent"]
  const statement = (round, side) => run.locator(`[data-round="${round}"] [data-statement="${side}"]`)
  async function open() {
    await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
    const chat = page.getByRole("region", { name: "Chat", exact: true })
    await chat.getByRole("button", { name: "Tools", exact: true }).click()
    await chat.getByRole("menuitem", { name: "Dispute simulation", exact: true }).click()
    await dialog.waitFor()
  }
  async function checkCitations(parent) {
    const citations = parent.locator("[data-citation]")
    assert.deepEqual(await citations.locator("blockquote").allTextContents(), assessment.citations.map(item => item.quote))
    assert.deepEqual(await citations.locator("a").evaluateAll(links => links.map(link => link.href)),
      order.slice(0, 2).map(id => url + "?revision=2&clause=" + id))
  }

  let confirmed = 0
  async function advance(round, roles, transcript) {
    const stage = roles.includes("arbiter") ? "assessment" : "round"
    await button("Preview " + stage).click()
    await preview.waitFor()
    assert.equal(await preview.locator("[data-dispatch]").count(), roles.length)
    const approved = new Map()
    for (const role of roles) {
      const dispatch = preview.locator(`[data-dispatch="${role}"]`)
      const notice = await dispatch.innerText()
      for (const detail of [routes[role], "https://api.openai.com", "Configured retention in days · 30", "Reserve up to £"]) {
        assert(notice.includes(detail), detail)
      }
      await dispatch.getByText("Inspect the exact text", { exact: true }).click()
      const input = await dispatch.locator("pre[data-input]").innerText()
      const instructions = await dispatch.locator("pre[data-instructions]").innerText()
      assert.deepEqual(JSON.parse(input), { case: shared, agreement, role, round, transcript })
      assert(!input.includes("gpt-"))
      assert(instructions.trim())
      approved.set(role, { input, instructions })
    }
    assert.equal(new Set([...approved.values()].map(call => call.instructions)).size, roles.length)
    assert.equal(requests().length, confirmed)
    await button("Confirm " + stage).click()
    await preview.waitFor({ state: "hidden" })
    for (const role of roles) {
      if (role === "arbiter") await result.waitFor()
      else {
        const item = statement(round, role)
        assert.equal(await item.locator("[data-argument]").innerText(), position(role, round).argument)
        assert((await item.innerText()).includes(routes[role]))
        await checkCitations(item)
      }
    }
    const calls = requests().slice(confirmed)
    assert.equal(calls.length, roles.length)
    for (const { method, url, redirect, payload } of calls) {
      assert.deepEqual([method, url, redirect], ["POST", "https://api.openai.com/v1/responses", "error"])
      const { role } = JSON.parse(payload.input)
      assert.deepEqual({ input: payload.input, instructions: payload.instructions }, approved.get(role))
      approved.delete(role)
      assert.equal(payload.model, routes[role])
      assert.equal(payload.store, false)
      assert.deepEqual(payload.tools, [])
      for (const excluded of [priorChat, privateNote, ...order, session.id]) assert(!JSON.stringify(payload).includes(excluded))
    }
    confirmed += roles.length
  }

  await open()
  for (const [label, key] of [["Claimant", "claimant"], ["Respondent", "respondent"], ["Dispute", "issue"],
    ["Shared facts", "facts"], ["Assumptions", "assumptions"], ["Available evidence", "evidence"]]) {
    await field(label).fill(shared[key])
  }
  await control("checkbox", "Focus on active clause").check()
  await select("Rounds").selectOption("2")
  await select("Your role").selectOption("")
  await select("Claimant model").selectOption(routes.claimant)
  await select("Respondent model").selectOption(routes.respondent)
  await select("Reviewer model").selectOption(routes.arbiter)
  await button("Start simulation").click()
  const firstId = await run.getAttribute("data-simulation-run")
  await advance(1, sides, [])
  const released = round => sides.map(side => ({ side, round, ...position(side, round) }))
  await page.reload()
  await open()
  assert.equal(await run.getAttribute("data-simulation-run"), firstId)
  assert.equal(await statement(1, "claimant").locator("[data-argument]").innerText(), position("claimant", 1).argument)
  await advance(2, sides, released(1))
  await advance(2, ["arbiter"], [...released(1), ...released(2)])
  for (const side of sides) {
    for (const [point, text] of Object.entries(assessment[side])) {
      assert.equal(await result.locator(`[data-position="${side}"] [data-point="${point}"]`).innerText(), text)
    }
  }
  for (const key of ["disputed", "missing", "reasoning", "amendment", "effect"]) {
    assert.equal(await result.locator(`[data-${key}]`).innerText(), assessment[key])
  }
  await checkCitations(result)
  assert.equal(await run.locator("[data-charge][data-status=settled]").count(), 5)
  assert.equal((await readContract(pool, scope)).revision, 2)

  await page.reload()
  await open()
  assert.equal(await result.locator("[data-reasoning]").innerText(), assessment.reasoning)
  await button("Reuse setup").click()
  assert.equal(await field("Dispute").inputValue(), shared.issue)
  await select("Your role").selectOption("claimant")
  await button("Start simulation").click()
  assert.notEqual(await run.getAttribute("data-simulation-run"), firstId)
  const human = "The Client should identify who published the design."
  assert(await button("Preview round").isDisabled())
  await field("Your statement").fill(human)
  await advance(1, ["respondent"], [])
  assert.equal(await statement(1, "claimant").locator("[data-argument]").innerText(), human)
  assert.equal(await run.locator("[data-charge]").count(), 1)
  await button("Stop simulation").click()
  await button("Confirm stop").click()
  await button("Confirm stop").waitFor({ state: "hidden" })
  await dialog.locator(`[data-simulation-history] button[data-case="${firstId}"]`).click()
  assert.equal(await result.locator("[data-reasoning]").innerText(), assessment.reasoning)
  const address = page.url()
  // AST-005: a deep link must select the earlier assessment, never the newer
  // stopped simulation or its private statement. Opening it cannot run a round.
  await page.goto(origin + "/workspace/" + scope.organisationId + "/tasks")
  const completed = page.locator('[data-centre-row="completed"] [data-centre-open]')
  const link = new URL(await completed.getAttribute("href"), origin)
  assert.equal(link.href, url + "#chat?session=" + session.id + "&simulation=" + firstId)
  await page.goto(link.href)
  assert.equal(await run.getAttribute("data-simulation-run"), firstId)
  assert.equal(await result.locator("[data-reasoning]").innerText(), assessment.reasoning)
  assert(!(await run.innerText()).includes(human))
  await button("Close simulation").click()
  await dialog.waitFor({ state: "hidden" })
  await page.goto(link.href.replace(firstId, randomUUID()))
  await dialog.locator("[data-task-unavailable]").waitFor()
  assert.equal(await run.count(), 0)
  assert.equal(await dialog.locator("[data-case]").count(), 0)
  assert.equal(requests().length, confirmed)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(address)
  await page.locator(".document-actions").getByRole("button", { name: "Чат", exact: true }).click()
  await page.getByRole("button", { name: "Инструменты", exact: true }).click()
  await page.getByRole("menuitem", { name: "Симуляция спора", exact: true }).click()
  const russian = page.getByRole("dialog", { name: "Симуляция спора", exact: true })
  await russian.locator(`[data-case="${firstId}"]`).click()
  await russian.getByRole("heading", { name: /Независимая оценка/ }).waitFor()
  assert.equal(await russian.locator("[data-reasoning]").innerText(), assessment.reasoning)
  assert.equal(requests().length, 6)
  const usage = await readAiUsage(pool, scope)
  assert.equal(usage.totals.count, confirmed)
  assert(usage.spentPence > 0 && usage.reservedPence === 0)
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
