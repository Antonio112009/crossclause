// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 920 } })
page.setDefaultTimeout(9000)
const test = name => page.locator("[data-test-" + name + "]")
const memory = name => page.locator("[data-memory-" + name + "]")
const company = "Our professional indemnity cover ends in June."
const client = "Approvals require two directors."
const updated = "Our cover has been renewed."
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + label + ".png" })
}
try {
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: page.url().split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const href = page.url() + "/projects/" + scope.projectId + "/contracts/"
  const another = randomUUID()
  const parties = [randomUUID(), randomUUID()]
  assert(await createProject(pool, scope, scope.projectId, "Insurance"))
  for (const clientId of parties) {
    assert(await createOrganisationClient(pool, scope, clientId, "Northbank Studio"))
    assert(await linkProjectClient(pool, scope, clientId))
  }
  assert(await createContract(pool, scope, "Services agreement"))
  assert(await createContract(pool, { ...scope, contractId: another }, "Renewal"))

  async function open(id) {
    await page.goto(href + id)
    await page.locator("[contenteditable]").first().waitFor()
    await openPanelTab(page, "Checks")
    await test("open").click()
    await test("name").or(test("edit")).first().waitFor()
  }
  await open(scope.contractId)
  await test("name").fill("Check the renewal")
  await test("expectation").fill("Obtain approval before renewal.")
  await test("fact").fill(company)
  await test("source").fill("Private insurance note")
  await test("status").selectOption("confirmed")
  await memory("capture").click()
  await memory("save").click()
  await memory("select").check()
  const names = await memory("profile").locator("option").allTextContents()
  assert.equal(new Set(names).size, 3)
  await memory("profile").selectOption(parties[0])
  await memory("new").click()
  await memory("text").fill(client)
  await memory("kind").selectOption("hypothetical")
  await memory("save").click()
  await memory("select").check()
  await capture("memory")
  await memory("profile").selectOption(parties[1])
  assert.equal(await memory("entry").count(), 0)
  await memory("new").click()
  await memory("text").fill("A different client's approval rule.")
  await memory("save").click()
  await memory("select").waitFor()
  assert(await memory("select").isDisabled())
  await memory("use").click()
  assert.equal(await test("name").inputValue(), "Check the renewal")
  assert.deepEqual(await test("fact").evaluateAll(els => els.map(el => el.value)), [company, client])
  assert.deepEqual(await test("status").evaluateAll(els => els.map(el => el.value)), ["confirmed", "hypothetical"])
  assert.equal(await memory("link").count(), 2)
  await test("save").click()
  await test("comparison").waitFor()
  await test("close").click()

  await open(another)
  await memory("open").click()
  await memory("select").check()
  await memory("use").click()
  assert.equal(await test("fact").inputValue(), company)
  assert.equal(await test("source").inputValue(), "Private insurance note")
  await test("source").fill("Manual override")
  assert.equal(await memory("link").count(), 0)
  await memory("manage").click()
  await memory("edit").click()
  assert(await memory("profile").isDisabled())
  await memory("text").fill(updated)
  await memory("save").click()
  await memory("entry").waitFor()
  await page.keyboard.press("Escape")
  await memory("dialog").waitFor({ state: "hidden" })
  assert(await test("dialog").isVisible())
  assert.equal(await test("source").inputValue(), "Manual override")

  await open(scope.contractId)
  await test("edit").click()
  await memory("newer").waitFor()
  assert.equal(await test("fact").first().inputValue(), company)
  await memory("accept").click()
  assert.equal(await test("fact").first().inputValue(), updated)
  await test("save").click()
  await test("comparison").waitFor()
  await page.setViewportSize({ width: 920, height: 820 })
  await memory("manage").click()
  await memory("forget").click()
  await memory("confirm").waitFor()
  assert.match(await memory("dialog").innerText(), /history will remain/)
  assert(await memory("dialog").evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await memory("confirm").click()
  await memory("confirm").waitFor({ state: "hidden" })
  await memory("close").click()
  await test("edit").click()
  await memory("missing").waitFor()
  await memory("detach").first().click()
  assert.equal(await test("fact").first().inputValue(), updated)
  await test("save").click()
  await test("comparison").waitFor()
  assert.equal(await memory("link").count(), 1)
  assert(!await page.evaluate(() => /Private insurance note|Approvals require/.test(JSON.stringify([localStorage, sessionStorage]))))
} catch (error) {
  await capture("memory-error")
  console.error(await page.locator("[data-memory-error], [data-test-error]").allTextContents())
  throw error
} finally {
  await Promise.all([browser.close(), pool.end()])
}
