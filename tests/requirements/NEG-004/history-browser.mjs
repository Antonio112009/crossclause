// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { terms, returned } from "../NEG-002/advice.mjs"
import { journal, findings } from "./history-fixture.mjs"
import { historyOpen, setRedLines } from "../../../src/server/negotiation-history.ts"
import { confirmed, counter, point } from "../NEG-005/strategy-example.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const order = ["payment", "services", "termination"]

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const blocked = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    blocked.push("external browser request")
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("dialog", dialog => dialog.accept())
  const field = name => page.locator("[data-neg-" + name + "]")
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Studio"))
  assert(await createContract(pool, scope, "Services agreement"))
  const href = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const later = "Our internal draft now caps liability at double the fees."
  for (const base of [1, 2]) {
    const clauses = Object.fromEntries(order.map((id, i) => [id, {
      type: "doc", attrs: { title: ["Payment", "Liability", "Termination"][i] },
      content: [{ type: "paragraph", content: [{ type: "text", text: base === 2 && i === 1 ? later : terms[i] }] }],
    }]))
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft: { order, clauses } })).revision, base + 1)
  }

  const flag = (source, kind) => page.locator('[data-neg-flag="' + source + '"][data-kind="' + kind + '"]')
  const inspect = async (number) => {
    await page.locator('[data-neg-history-entry="' + number + '"]').click()
    const details = page.locator('[data-neg-history-detail="' + number + '"]')
    await details.waitFor()
    return details.innerText()
  }
  const compare = async (proposal) => {
    await field("mode").selectOption("extract")
    await field("target").selectOption("1")
    await field("text").fill(returned)
    await field("compare").click()
    await flag("client", "limit").waitFor()
    await field("position").selectOption("counter")
    await field("why").fill(point.reason)
    await field("counter").fill(proposal)
    await field("concession").selectOption("us")
  }
  const record = async label => {
    await field("record-toggle").click()
    await field("label").fill(label)
    await field("party").fill("North Bridge Studio")
    await field("date").fill("2026-11-30")
  }
  await page.goto(href)
  await openPanelTab(page, "Checks")
  await field("open").click()
  await page.waitForURL(href + "/negotiation")
  await field("rules-toggle").click()
  await field("rule-add").click()
  assert.equal(await field("rule-kind").inputValue(), "payment")
  await field("rule-value").fill("30")
  await field("rules-save").click()
  await field("rules-saved").waitFor()
  await field("rules-toggle").click()
  await compare(confirmed)
  assert.equal(await field("strategy-selected").count(), 0)
  await field("agreed-toggle").check()
  await record("Invoice terms")
  assert(await field("record-save").isDisabled())
  await field("agreed").fill(confirmed)
  await field("record-save").click()
  await page.locator('[data-neg-record-saved="1"]').waitFor()
  await field("follow-up").click()
  assert.equal(await field("agreed-toggle").isChecked(), false)
  assert.equal(await field("concession").inputValue(), "none")
  assert.equal(await field("label").inputValue(), "")
  await page.reload()
  await field("history-toggle").click()
  assert((await inspect(1)).includes(confirmed))
  assert.equal(requests().length, 0)
  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review", "drafting"],
    fields: ["question", "document", "negotiation"], projectIds: [scope.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }))
  await page.goto(href + "/negotiation")
  await compare(counter)
  assert((await flag("client", "longer").innerText()).includes(confirmed))
  assert((await flag("position", "longer").innerText()).includes(confirmed))
  await flag("position", "limit").waitFor()
  await field("reply").click()
  const edited = (await field("draft").inputValue()).replace("35 days", "28 days")
  await field("draft").fill(edited)
  await flag("reply", "longer").waitFor()
  assert.equal(await flag("reply", "limit").count(), 0)
  await field("edit").click()
  await field("strategy-selected").check()
  await field("strategy-preview").click()
  const preview = field("strategy-request").locator("pre").last()
  assert.equal(JSON.parse(await preview.textContent()).reply, "")
  await field("strategy-reply").check()
  assert.equal(await field("strategy-request").count(), 0)
  await field("strategy-preview").click()
  const outbound = await preview.textContent()
  assert.equal(JSON.parse(outbound).reply, edited)
  assert(outbound.includes(confirmed))
  for (const hidden of [later, "North Bridge Studio", "Invoice terms", terms[2]]) assert(!outbound.includes(hidden))
  assert.equal(requests().length, 0)
  await field("strategy-confirm").click()
  await field("strategy-results").waitFor()
  assert.equal(requests().length, 1)
  assert.equal(requests()[0].input, outbound)
  assert.equal(await field("strategy-finding").count(), 3)
  for (const finding of findings) assert((await field("strategy-results").innerText()).includes(finding.risk))
  await field("reopen").click()
  assert.equal(await field("draft").inputValue(), edited)
  await field("edit").click()
  await field("counter").fill(counter.replace("35 days", "28 days"))
  assert.equal(await flag("position", "limit").count(), 0)
  await flag("position", "longer").waitFor()
  assert.equal(await field("strategy-finding").count(), 0)
  await record("Дополнительная отсрочка")
  assert.equal(await field("include-reply").count(), 0)
  // A concurrent update must not silently commit the draft under a new policy.
  assert.equal((await setRedLines(pool, scope, { id: randomUUID(), policy: 1, rules: [{ kind: "payment", value: "25" }] })).status, "saved")
  await field("record-save").click()
  await page.locator('[data-neg-record-error="conflict"]').waitFor()
  await field("refresh").click()
  await flag("position", "limit").waitFor()
  assert.equal(await field("label").inputValue(), "Дополнительная отсрочка")
  await field("record-save").click()
  await page.locator('[data-neg-record-saved="2"]').waitFor()
  await page.reload()
  await field("history-toggle").click()
  const second = await inspect(2)
  assert(second.includes("28 days"))
  assert.equal(await field("history-entry").count(), 2)
  const saved = await historyOpen(pool, scope, 2)
  assert.equal(saved.reply, "")
  assert.equal(saved.agreements, 0)
  assert.equal(saved.concessions, 1)
  assert(!JSON.stringify(saved).includes(findings[0].risk))
  assert.equal((await historyOpen(pool, scope, 1)).agreements, 1)
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.equal(requests().length, 1)
  await page.setViewportSize({ width: 768, height: 1024 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.reload()
  await field("mode").selectOption("extract")
  await field("target").selectOption("1")
  await field("text").fill(terms[0])
  await field("compare").click()
  await record("Принят исходный текст")
  assert(await field("record-save").isDisabled())
  await field("confirmations").locator("summary").click()
  assert.equal(await field("confirm-clause").count(), 1)
  await field("confirm-clause").check()
  await field("record-save").click()
  await page.locator('[data-neg-record-saved="3"]').waitFor()
  await field("history-toggle").click()
  assert((await inspect(3)).includes(terms[0]))
  const closure = await historyOpen(pool, scope, 3)
  assert.equal(closure.count, 0)
  assert.equal(closure.agreements, 1)
  assert.equal(closure.points[0].agreed, terms[0])
  assert.equal(requests().length, 1)
  assert.deepEqual(blocked, [])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await pool.end()
}
