// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, journal } from "../REV-004/agreement-review-fixture.mjs"

const calls = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").length : 0
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  context.setDefaultTimeout(10_000)
  const external = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  const newTab = async link => {
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click()])
    return tab
  }
  const page = await context.newPage()
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Exhibition"))
  assert(await createContract(pool, scope, "Gallery agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, i) => [order[i], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const picker = tab => tab.getByRole("combobox", { name: "Conversation", exact: true })
  const primary = await picker(page).inputValue()
  await chat.getByRole("button", { name: "New conversation", exact: true }).click()
  await chat.getByLabel("Conversation name", { exact: true }).fill("Invoice terms")
  await chat.getByRole("button", { name: "Start conversation", exact: true }).click()
  await picker(page).locator("option:checked").filter({ hasText: "Invoice terms" }).waitFor({ state: "attached" })
  const session = await picker(page).inputValue()
  assert.notEqual(primary, session)
  const run = async tab => {
    const pane = tab.locator("[data-agent-task]")
    await pane.locator("[data-task-price]").click()
    await pane.locator("[data-task-confirm]").click()
  }
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
    .fill("Fix conflicting deadlines. Final invoices are payable within 14 days of receipt.")
  await chat.getByRole("button", { name: "Resolve conflicts", exact: true }).click()
  await run(page)
  await chat.locator("[data-task-inspect]").waitFor()
  await picker(page).selectOption(primary)
  const centre = await newTab(chat.locator("[data-task-centre-link]"))
  await centre.waitForURL(workspace + "/tasks")
  const panel = centre.locator("[data-task-centre]")
  const pending = panel.locator('[data-centre-row="decision"]')
  await pending.waitFor()
  await panel.getByText(/Compare edits/).click()
  assert.equal(await panel.locator("ins").count(), 2)
  assert.deepEqual(await panel.locator("ins").allTextContents(), ["14 days", "14 days"])
  assert.equal((await readContract(pool, scope)).revision, 2)
  const search = panel.locator("[data-centre-search]")
  await search.fill("Different agreement")
  await pending.waitFor({ state: "hidden" })
  await search.fill("Gallery")
  await pending.waitFor()
  await search.fill("")

  // Use saved receipts as the independent cost reference. A recheck is a
  // second charge on the same task, never another copy of the first charge.
  const follow = async (row, count) => {
    const sessions = await openDocumentConversations(pool, scope)
    const turns = sessions.find(item => item.id === session).messages.filter(item => item.usage)
    assert.equal(turns.length, count)
    const pence = turns.reduce((sum, item) => sum + item.usage.pence, 0)
    assert(pence > 0)
    assert((await panel.locator("[data-centre-charged]").innerText()).includes("£" + (pence / 100).toFixed(2)))
    const turn = turns.at(-1).turnId
    const link = row.locator("[data-centre-open]")
    const url = new URL(await link.getAttribute("href"), origin)
    assert.equal(url.href, contract + "#chat?session=" + session + "&turn=" + turn)
    const tab = await newTab(link)
    await tab.locator('[data-task-selected="' + turn + '"]').waitFor()
    assert.equal(await picker(tab).inputValue(), session)
    assert.equal(calls(), count)
    return tab
  }
  const editor = await follow(pending, 1)
  assert.equal((await readContract(pool, scope)).revision, 2)
  await editor.locator("[data-task-inspect]").click()
  await run(editor)
  await editor.locator("[data-task-outcome]").waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  await editor.close()
  await centre.bringToFront()
  await panel.locator("[data-centre-refresh]").click()
  const completed = panel.locator('[data-centre-row="completed"]')
  await completed.waitFor()
  assert.equal(await pending.count(), 0)
  const result = await follow(completed, 2)
  assert.match(await result.locator("[data-task-outcome]").innerText(), /Revision 3 rechecked/)
  assert.equal(await result.locator("[data-task-inspect]").count(), 0)

  const wrongSession = await context.newPage()
  const target = new URL(await completed.locator("[data-centre-open]").getAttribute("href"), origin)
  await wrongSession.goto(target.href.replace(session, primary))
  await wrongSession.locator("[data-task-unavailable]").waitFor()
  assert.equal(await wrongSession.locator("[data-task-selected]").count(), 0)

  await centre.bringToFront()
  await centre.setViewportSize({ width: 390, height: 844 })
  await completed.locator("[data-centre-details]").click()
  assert(await centre.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  // A failed or denied refresh must remove the previous private report.
  const refresh = workspace + "/tasks/refresh"
  const reload = panel.locator("[data-centre-refresh]")
  await centre.route(refresh, route => route.fulfill({ status: 503 }))
  await reload.click()
  await panel.getByText(/Could not load your tasks/).waitFor()
  assert.equal(await completed.count(), 0)
  await centre.unroute(refresh)
  await reload.click()
  await completed.waitFor()
  await centre.route(refresh, route => route.fulfill({ status: 404 }))
  await reload.click()
  await panel.getByText(/no longer have access/).waitFor()
  assert.equal(await panel.locator("[data-centre-charged]").count(), 0)
  assert.equal(calls(), 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
