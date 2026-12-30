// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { journal, reading, terms } from "./semantic-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })
const order = ["acceptance", "payment", "services"]

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const blocked = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    blocked.push("external browser request")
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
  assert(await createProject(pool, scope, scope.projectId, "Private studio"))
  assert(await createContract(pool, scope, "Hosting agreement"))
  const address = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const id = randomUUID()
  assert.equal((await manageCompanyExperience(pool, scope, { action: "activate", version: 0, id,
    spec: { topic: "acceptance", scope: "all", safeguards: ["deadline"] } })).status, "ready")
  const clauses = Object.fromEntries(order.map((key, i) => [key, {
    type: "doc", attrs: { title: ["Acceptance", "Fees", "Hosted services"][i] },
    content: [{ type: "paragraph", content: [{ type: "text", text: terms[i] }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).revision, 2)
  const note = "Private board discussion"
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: note }))
  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, scope, 0, policy))

  async function preview(panel) {
    await panel.locator("[data-semantic-preview]").click()
    const outbound = panel.locator("[data-semantic-request]")
    await outbound.waitFor()
    assert.match(await outbound.innerText(), /£\d+\.\d{2}/)
    await outbound.locator("summary").click()
    const [instructions, input] = await outbound.locator("pre").allTextContents()
    const parsed = JSON.parse(input)
    assert.deepEqual(parsed.clauses.map(item => item.text), terms)
    for (const secret of [scope.projectId, scope.contractId, id, note]) assert(!input.includes(secret))
    await outbound.locator("summary").click()
    return { instructions, input }
  }

  async function confirm(panel, ru) {
    const count = requests().length
    const sent = await preview(panel)
    assert.equal(JSON.parse(sent.input).role, "supplier")
    assert.equal(requests().length, count)
    await panel.locator("[data-semantic-confirm]").click()
    const result = panel.locator('[data-semantic-result][data-revision="2"]')
    await result.waitFor()
    const calls = requests()
    assert.equal(calls.length, count + 1)
    assert.equal(calls.at(-1).payload.instructions, sent.instructions)
    assert.equal(calls.at(-1).payload.input, sent.input)
    const sample = reading(ru)
    const finding = result.locator('[data-semantic-coverage="partial"]')
    assert((await result.innerText()).includes(sample.summary))
    assert((await result.innerText()).includes(ru ? "Как связаны пункты" : "How the clauses interact"))
    assert(!(await panel.innerText()).includes("semanticReview."))
    for (const value of [sample.findings[0].risk, sample.findings[0].question]) {
      assert((await finding.innerText()).includes(value))
      assert(!await page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), value))
    }
    assert.deepEqual(await finding.locator("blockquote").allTextContents(), terms)
    const anchors = finding.locator("[data-semantic-evidence] a")
    assert.deepEqual(await anchors.evaluateAll(items => items.map(a => a.href)),
      order.map(clause => address + "?revision=2&clause=" + clause))
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    const [source] = await Promise.all([context.waitForEvent("page"), anchors.last().click()])
    await source.waitForURL(address + "?revision=2&clause=services")
    await source.getByText(terms[2], { exact: true }).first().waitFor({ timeout: 10_000 })
    await source.close()
  }

  await page.goto(address)
  await openPanelTab(page, "Checks")
  const launch = button(page.locator(".inspector"), "Scenario checks")
  await launch.click()
  const library = page.locator(".scenario-library")
  await library.locator("[data-scenario=silence] button").click()
  const starter = library.locator("[data-semantic-review=silence]")
  await starter.locator("[data-semantic-toggle]").click()
  await preview(starter)
  const side = library.getByRole("combobox", { name: "Protected party" })
  await side.selectOption("client")
  assert.equal(await starter.locator("[data-semantic-confirm]").count(), 0)
  await side.selectOption("supplier")
  await button(library, "Run this check").click()
  const local = library.locator("[data-scenario-result=silence]")
  await local.waitFor()
  const before = await local.innerText()
  assert.deepEqual(requests(), [])
  await confirm(starter, false)
  assert.equal(await local.innerText(), before)
  await page.keyboard.press("Escape")
  await library.waitFor({ state: "detached" })

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(address)
  await openPanelTab(page, "Проверки")
  const company = button(page.locator(".inspector"), "Опыт компании")
  await company.click()
  const dialog = page.locator(".experience-dialog")
  const rule = dialog.locator("[data-semantic-review]")
  await rule.locator("[data-semantic-toggle]").click()
  await page.setViewportSize({ width: 900, height: 1024 })
  await preview(rule)
  await rule.locator("[data-semantic-depth]").selectOption("medium")
  assert.equal(await rule.locator("[data-semantic-confirm]").count(), 0)
  await confirm(rule, true)
  assert(await dialog.locator(".experience-body").evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "detached" })
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert((await readAiPolicy(pool, scope)).spentPence > 0)
  assert.equal(requests().length, 2)
  assert.deepEqual(blocked, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
