// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { after, before, journal, reason } from "./party-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const origin = process.env.CROSSCLAUSE_URL
const page = await browser.newPage({ viewport: { width: 1400, height: 910 } })
page.setDefaultTimeout(8500)
const panel = page.locator("[data-test-dialog]")
const element = name => panel.locator("[data-test-" + name + "]")
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await panel.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + label + ".png" })
}
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const text = value => ({ type: "text", text: value })
const term = (title, content) => ({ type: "doc", attrs: { title }, content: [{ type: "paragraph", content }] })
const save = async (scope, base, clauses) => {
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
}

try {
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  const schedule = { ...scope, contractId: randomUUID() }
  const base = page.url() + "/projects/" + scope.projectId + "/contracts/"
  const href = base + scope.contractId
  assert(await createProject(pool, scope, scope.projectId, "Studio launch"))
  assert(await createContract(pool, scope, "Services agreement"))
  assert(await createContract(pool, schedule, "Payment schedule"))
  const amend = (revision, wording) => save(schedule, revision, { payment: term("Due date", [text(wording)]) })
  await amend(1, before)
  const id = randomUUID()
  await save(scope, 1, {
    services: term("Development", [text("Delivery triggers invoicing under "), { type: "reference", attrs: { target: "payment" } }]),
    payment: term("Billing", [text("Timing follows the "), { type: "textVariable", attrs: referenceVariable(id, "payment schedule") }]),
    definitions: term("Other terms", [text("Private unrelated wording.")]),
  })
  assert(await linkContractClause(pool, scope, { id, projectId: scope.projectId, contractId: schedule.contractId,
    clause: "payment", revision: 2, relationship: "obligation", wording: "payment schedule" }))
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review"],
    fields: ["question", "document", "deal"], projectIds: [scope.projectId], maxBytes: 16384,
    retentionDays: 30, monthlyPence: 1000, runPence: 500 }))

  async function open(ru = false) {
    await page.goto(href)
    await page.locator("[contenteditable]").first().waitFor()
    if (ru) await page.getByRole("button", { name: "Показать или скрыть инспектор", exact: true }).click()
    await openPanelTab(page, ru ? "Проверки" : "Checks")
    await page.locator("[data-test-open]").click()
    await panel.waitFor()
    assert.doesNotMatch(await panel.innerText(), /contractTests\./)
  }
  await open()
  await element("name").fill("Payroll protection")
  await element("clause").selectOption("services")
  await element("role").selectOption("supplier")
  await element("expectation").fill("Be paid before the next payroll cycle.")
  await element("fact").fill("We pay staff every month.")
  await element("source").fill("Private accountant call")
  await element("status").selectOption("confirmed")
  await element("add").click()
  await element("fact").last().fill("The client may need an extra approval.")
  await capture("form")
  await element("save").click()
  await element("comparison").waitFor()
  assert.equal(await element("passage").count(), 3)
  assert.equal(await panel.locator('[data-change="same"]').count(), 3)
  await element("close").click()
  await amend(2, after)
  await open()
  await element("comparison").waitFor()
  await panel.locator("[data-impact-reasons~=wording]").waitFor()
  assert.equal(await panel.locator('[data-change="changed"]').count(), 1)
  assert.deepEqual(await panel.locator('[data-change="changed"] blockquote').allTextContents(), [before, after])
  assert.equal(requests().length, 0)
  await element("preview").click()
  await element("request").waitFor()
  const [instructions, input] = await element("request").locator("pre").allTextContents()
  const payload = JSON.parse(input)
  assert.equal(payload.before.length, 3)
  assert.equal(payload.after[2].revision, 3)
  assert.equal(payload.before[2].revision, 2)
  assert.deepEqual(payload.facts.map(f => [f.party, f.kind]), [["company", "confirmed"], ["client", "unknown"]])
  for (const hidden of [scope.projectId, scope.contractId, schedule.contractId, id, "Private", "Payroll protection"]) assert(!input.includes(hidden))
  assert.equal(requests().length, 0)
  await element("send").click()
  await element("result").waitFor()
  assert.equal(requests().length, 1)
  assert.equal(requests()[0].instructions, instructions)
  assert.equal(requests()[0].input, input)
  const loss = panel.locator('[data-test-finding="weaker"]')
  assert((await loss.innerText()).includes(reason))
  assert.deepEqual(await loss.locator("blockquote").allTextContents(), [before, after])
  assert.deepEqual(await loss.locator("a").evaluateAll(links => links.map(a => a.href)),
    [2, 3].map(number => base + schedule.contractId + "?revision=" + number + "&clause=payment"))
  await capture("result")
  assert(!await page.evaluate(() => /Payroll protection|Private accountant call/.test(JSON.stringify([localStorage, sessionStorage]))))
  await element("close").click()
  await amend(3, "Payment is due within 90 days of delivery.")
  await open()
  await panel.locator("[data-impact-reasons~=wording]").waitFor()
  await element("comparison").waitFor()
  const history = name => panel.locator("[data-history-" + name + "]")
  await history("record").click()
  await panel.locator("[data-impact-reasons~=ai]").waitFor()
  await history("open").click()
  await history("run").first().waitFor()
  assert.equal(await history("run").count(), 2)
  const old = history("run").last()
  await old.locator("summary").first().click()
  assert.deepEqual(await old.locator("blockquote").allTextContents(), [before, after])
  await capture("history")
  await old.locator("[data-history-replay]").click()
  await element("comparison").waitFor()
  assert.deepEqual(await panel.locator('[data-change="changed"] blockquote').allTextContents(), [before, after])
  assert.equal(requests().length, 1)
  await history("clear").click()
  await history("confirm").click()
  await history("empty").waitFor()
  await element("close").click()
  await amend(4, after)
  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.setViewportSize({ width: 920, height: 820 })
  await open(true)
  await element("comparison").waitFor()
  assert.equal(await element("result").count(), 0)
  assert.equal(await element("item").count(), 1)
  assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await capture("ru")
  await element("edit").click()
  await element("role").selectOption("client")
  assert.equal(await element("party").last().locator("option:checked").textContent(), "Исполнитель")
  await element("fact").last().fill("Исполнитель привлекает субподрядчиков.")
  await element("status").last().selectOption("hypothetical")
  await element("save").click()
  await element("comparison").waitFor()
  assert.deepEqual(await panel.locator('[data-change="changed"] blockquote').allTextContents(), [before, after])
  assert.match(await panel.locator(".ct-facts li").last().innerText(), /^Исполнитель ·/)
  await element("preview").click()
  await element("request").waitFor()
  const [buyerInstructions, buyerInput] = await element("request").locator("pre").allTextContents()
  assert.match(buyerInstructions, /Our company is the client\. The other party is the supplier\./)
  assert.equal(JSON.parse(buyerInput).facts[1].party, "supplier")
  await element("compare").click()
  await element("comparison").waitFor()
  await element("delete").click()
  await element("confirm-delete").click()
  await element("name").waitFor()
  assert.equal(await element("item").count(), 0)
  assert.equal(requests().length, 1)
} catch (error) {
  if (await panel.isVisible()) {
    console.error((await element("error").allTextContents()).join(" ").slice(0, 180))
    await capture("error")
  }
  throw error
} finally {
  await Promise.all([browser.close(), pool.end()])
}
