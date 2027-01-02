// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 910 } })
page.setDefaultTimeout(9000)
const md = (name, value) => page.locator(value ? `[data-md-${name}="${value}"]` : `[data-md-${name}]`)
const tab = name => md("tab", name).click()
const ref = ({ id, version }) => ({ id, version })
const run = (scope, operation) => runContractTest(pool, scope, "synthetic-secret", operation)
const history = async (scope, test) => (await run(scope, { action: "history", test: ref(test) })).runs
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + label + ".png" })
}

async function remember(scope, clientId, text, source) {
  const result = await run(scope, { action: "remember", fact: { clientId, kind: "confirmed", text, source } })
  assert.equal(result.status, "memory")
  return result.facts.find(item => item.text === text)
}

async function save(scope, title, fact) {
  const definition = {
    title, role: "supplier", clause: "payment", baseline: 2, expectation: "Ensure payment terms match our agreement.",
    facts: [{ party: fact.clientId ? "client" : "company", text: fact.text, source: fact.source, kind: fact.kind, memory: ref(fact) }],
  }
  const result = await run(scope, { action: "save", definition, revision: 2 })
  assert.equal(result.status, "saved")
  return result.test
}

try {
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const first = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  const second = { ...first, contractId: randomUUID() }
  const clientId = randomUUID()
  const namesake = clientId.slice(0, 9) + (clientId[9] === "a" ? "b" : "a") + clientId.slice(10)
  assert(await createProject(pool, first, first.projectId, "Studio launch"))
  for (const id of [clientId, namesake]) {
    assert(await createOrganisationClient(pool, first, id, "Northbank"))
    assert(await linkProjectClient(pool, first, id))
  }
  for (const [scope, title] of [[first, "Services agreement"], [second, "Support agreement"]]) {
    assert(await createContract(pool, scope, title))
    const payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Pay within 14 days." }] }] }
    const draft = { order: ["payment"], clauses: { payment } }
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  }
  const original = await remember(first, null, "Payment is due in 14 days.", "Private board minute")
  const alternative = await remember(first, null, "Payment is due in 45 days.", "Private sales record")
  const customer = await remember(second, clientId, "Two directors must approve payment.", "Private client call")
  const other = await remember(first, namesake, "Use a purchase order.", "Procurement meeting")
  const primary = await save(first, "Payment deadline", original)
  const secondary = await save(second, "Payment approvals", customer)

  await page.locator('.workspace-menu a[href$="/memory"]').click()
  await page.waitForURL(`${origin}/workspace/${first.organisationId}/memory`)
  await tab("facts")
  const card = md("fact", original.id)
  await card.waitFor()
  assert.equal(await md("fact").count(), 4)
  const filter = page.locator(".memory-dashboard select")
  for (const fact of [customer, other]) {
    const label = "Northbank · " + fact.clientId.slice(0, 10)
    assert.equal(await filter.locator(`option[value="${fact.clientId}"]`).textContent(), label)
    assert((await md("fact", fact.id).innerText()).includes(label))
  }
  await capture("dashboard-facts")
  await md("search").fill(customer.source)
  await card.waitFor({ state: "hidden" })
  assert.equal(await md("fact").count(), 1)
  assert((await md("fact", customer.id).innerText()).includes(customer.text))
  await md("search").clear()
  await card.waitFor()
  await filter.selectOption("company")
  assert.equal(await md("fact").count(), 2)
  for (const fact of [customer, other]) {
    await filter.selectOption(fact.clientId)
    assert.equal(await md("fact").count(), 1)
    assert(await md("fact", fact.id).isVisible())
  }
  await filter.selectOption("")
  await tab("conflicts")
  const pair = md("conflict", "quantity")
  await pair.waitFor()
  assert.equal(await md("conflict").count(), 1)
  for (const fact of [original, alternative]) assert((await pair.innerText()).includes(fact.text))
  await capture("dashboard-conflict")

  await tab("facts")
  await card.locator("[data-md-edit]").click()
  const updated = "Payment is due in 21 days."
  const source = "Private finance update"
  assert.equal(await card.locator("[data-md-source]").inputValue(), original.source)
  await card.locator("[data-md-text]").fill(updated)
  await card.locator("[data-md-source]").fill(source)
  await card.locator("[data-md-save]").click()
  await card.locator("[data-md-history]").click()
  const versions = card.locator("[data-md-version]")
  await versions.first().waitFor()
  assert.deepEqual(await versions.evaluateAll(items => items.map(item => item.dataset.mdVersion)), ["2", "1"])
  for (const value of [updated, source]) assert((await versions.first().innerText()).includes(value))
  for (const value of [original.text, original.source]) assert((await versions.last().innerText()).includes(value))
  await capture("dashboard-history")

  await tab("checks")
  const affected = md("agreement", first.contractId)
  await affected.locator("[data-md-adopt]").waitFor()
  assert(await md("test", primary.id).isDisabled())
  assert(await affected.locator("[data-md-all]").isDisabled())
  for (const wording of [original.text, original.source, updated, source]) assert((await affected.innerText()).includes(wording))
  assert.deepEqual((await run(first, { action: "list" })).tests[0].definition, primary.definition)
  await affected.locator("[data-md-adopt]").click()
  await affected.locator("[data-md-adopt]").waitFor({ state: "hidden" })
  const [accepted] = (await run(first, { action: "list" })).tests
  assert.equal(accepted.version, primary.version + 1)
  assert.deepEqual(accepted.definition.facts[0], { party: "company", kind: "confirmed", text: updated, source,
    memory: { id: original.id, version: 2 } })
  for (const [scope, test] of [[first, accepted], [second, secondary]]) {
    await md("agreement", scope.contractId).locator("[data-md-all]").check()
    assert(await md("test", test.id).isChecked())
  }
  assert.equal(await md("mode", "local").getAttribute("aria-pressed"), "true")
  await md("preview").click()
  await md("run").waitFor()
  assert.equal(await md("total").innerText(), "£0.00")
  await capture("dashboard-quote")
  for (const [scope, test] of [[first, accepted], [second, secondary]]) assert.deepEqual(await history(scope, test), [])
  await md("run").click()
  await md("outcome", "recorded").nth(1).waitFor()
  for (const [scope, test] of [[first, accepted], [second, secondary]]) {
    const runs = await history(scope, test)
    assert.equal(runs.length, 1)
    assert.deepEqual(runs[0].definition, test.definition)
    assert.equal(runs[0].evaluation, undefined)
  }
  assert(!await page.evaluate(() => /Private board minute|Private client call|Private finance update/.test(
    JSON.stringify([sessionStorage, localStorage, location.href]))))
  await capture("dashboard-results")

  await tab("facts")
  await card.waitFor()
  assert.equal(await setProjectArchived(pool, first, 1, true), "saved")
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await card.waitFor({ state: "detached" })
  await md("tab", "facts").waitFor()
  assert.equal(await md("fact").count(), 0)
  assert(!(await page.locator(".memory-dashboard").innerText()).includes(source))
} catch (error) {
  await capture("dashboard-error")
  console.error(await page.locator('[role="alert"]').allTextContents())
  throw error
} finally {
  await Promise.all([browser.close(), pool.end()])
}
