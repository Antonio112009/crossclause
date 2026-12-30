// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { journal, findings } from "./deal-fixture.mjs"
import { message, old, proposal, revise, setupDeal } from "./deal-example.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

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
  const field = name => page.locator("[data-deal-" + name + "]")
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Studio"))
  assert(await createContract(pool, scope, "Services agreement"))
  const href = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId

  const { earlier, round } = await setupDeal(pool, scope)
  await page.goto(href)
  await openPanelTab(page, "Checks")
  await field("open").click()
  await page.waitForURL(href + "/deal-consistency")
  await field("permission").waitFor()
  assert.equal(await field("preview").count(), 0)
  assert.equal(await field("source").count(), 0)
  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review"],
    fields: ["question", "document", "deal"], projectIds: [scope.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }))
  await page.goto(href + "/deal-consistency")
  assert(await field("preview").isDisabled())
  const file = (name, text) => field("file").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) })
  await file("private.unsupported", "test")
  await field("file-error").waitFor()
  assert(await field("add").isDisabled())
  await file("private-bid.txt", proposal)
  await page.waitForFunction(value => document.querySelector("[data-deal-text]")?.value === value, proposal)
  await field("label").fill("Предложение на разработку сайта")
  await field("attribution").locator("summary").click()
  await field("author").fill("North Bridge Studio")
  await field("date").fill("2026-11-11")
  await field("standing").selectOption("proposed")
  await field("add").click()
  await field("kind").selectOption("correspondence")
  await field("label").fill("Письмо о передаче проекта")
  await field("text").fill(message)
  await field("standing").selectOption("unknown")
  await field("add").click()
  await field("kind").selectOption("record")
  await field("record").selectOption(earlier.contractId)
  await field("load").click()
  await field("clause").selectOption("2")
  await field("standing").selectOption("agreed")
  await field("add").click()
  await field("kind").selectOption("round")
  await field("term").selectOption("0")
  assert(await field("standing").isDisabled())
  await field("priority").selectOption("source")
  await field("add").click()
  assert.equal(await field("source").count(), 4)
  assert.equal(requests().length, 0)
  await field("preview").click()
  const preview = field("request").locator("pre").last()
  const outbound = await preview.textContent()
  const data = JSON.parse(outbound)
  assert.deepEqual(data.sources.map(item => item.kind), ["proposal", "correspondence", "record", "round"])
  assert.deepEqual(data.sources.map(item => item.standing), ["proposed", "unknown", "agreed", "agreed"])
  assert.equal(data.sources[2].text, "2. Delivery\n" + old[1])
  assert.equal(data.sources[3].priority, "source")
  for (const hidden of ["private-bid.txt", "North Bridge Studio", "2026-11-11", "Предложение на разработку сайта",
    round.label, round.party, round.reply, old[0], earlier.contractId]) assert(!outbound.includes(hidden))
  await field("edit").first().click()
  assert.equal(await field("request").count(), 0)
  await field("text").fill(proposal + " The fee excludes hosting.")
  assert(await field("preview").isDisabled())
  await field("add").click()
  await field("preview").click()
  const approved = await preview.textContent()
  assert.notEqual(approved, outbound)
  assert.equal(requests().length, 0)
  await field("confirm").click()
  await field("results").waitFor()
  assert.equal(requests().length, 1)
  assert.equal(requests()[0].input, approved)
  assert.equal(await field("finding").count(), 4)
  const report = await field("results").innerText()
  for (const finding of findings) {
    assert(report.includes(finding.term))
    assert(report.includes(finding.impact))
    assert(report.includes(finding.action))
  }
  assert.equal(await field("target").first().getAttribute("href"), new URL(href).pathname + "?revision=2&clause=payment")
  await field("filter").selectOption("missing")
  assert.equal(await field("finding").count(), 1)
  assert.equal(await field("wording").count(), 0)
  await field("filter").selectOption("")
  await page.setViewportSize({ width: 768, height: 1024 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await revise(pool, earlier, 2, [old[0], "New deadline.", old[2]])
  await field("refresh").click()
  await field("stale").first().waitFor()
  assert.equal(await field("results").count(), 0)
  assert(await field("preview").isDisabled())
  await field("remove").nth(2).click()
  assert.equal(await field("source").count(), 3)
  assert(await field("preview").isEnabled())
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.equal(requests().length, 1)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await field("refresh").click()
  await field("stale").waitFor()
  await field("preview").waitFor({ state: "hidden" })
  assert(!(await page.locator("body").innerText()).includes("North Bridge Studio"))
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")
  await field("refresh").click()
  await field("preview").waitFor()
  assert.equal(await field("source").count(), 3)
  assert.deepEqual(blocked, [])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await pool.end()
}
