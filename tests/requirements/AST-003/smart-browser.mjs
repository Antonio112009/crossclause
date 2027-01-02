// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { account, insurance, journal, previous, request } from "./smart-fixture.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1400, height: 910 } })
const page = await context.newPage()
page.setDefaultTimeout(9000)
const smart = name => page.locator("[data-smart-" + name + "]")
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + label + ".png" })
}
const ref = ({ id, version }) => ({ id, version })

try {
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  const href = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const clientId = randomUUID()
  const namesake = clientId.slice(0, 9) + (clientId[9] === "a" ? "b" : "a") + clientId.slice(10)
  const clientName = "Private directory client"
  const label = id => clientName + " · " + id.slice(0, 10)
  assert(await createProject(pool, scope, scope.projectId, "Launch"))
  for (const id of [clientId, namesake]) {
    assert(await createOrganisationClient(pool, scope, id, clientName))
    assert(await linkProjectClient(pool, scope, id))
  }
  assert(await createContract(pool, scope, "Development agreement"))
  const clause = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Confidential terms." }] }] }
  const draft = { order: ["services"], clauses: { services: clause } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review"],
    fields: ["question", "deal"], projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30,
    monthlyPence: 1000, runPence: 500 }))
  const run = operation => runContractTest(pool, scope, "synthetic-secret", operation)
  const fact = { text: previous, source: "Private note", kind: "confirmed" }
  const memory = ref((await run({ action: "remember", fact: { ...fact, clientId: null } })).facts[0])
  const clientText = "Renewals require two approvals."
  const original = await run({ action: "remember", fact: { ...fact, text: clientText, clientId } })
  const definition = { title: "Insurance check", role: "supplier", clause: "services", baseline: 2,
    expectation: "Keep exposure within available cover.", facts: [{ ...fact, party: "company", memory }] }
  const test = ref((await run({ action: "save", revision: 2, definition })).test)
  const { comparison } = await run({ action: "compare", revision: 2, test })
  assert.equal((await run({ action: "record", revision: 2, test, stamp: comparison.stamp })).status, "recorded")

  await page.goto(href)
  await page.locator("[contenteditable]").first().waitFor()
  await openPanelTab(page, "Chat")
  const composer = page.locator(".document-chat-composer textarea")
  await composer.fill(account)
  await smart("open").click()
  assert.equal(await smart("message").inputValue(), account)
  assert.equal(await smart("compare").count(), 1)
  await smart("inspect").click()
  await smart("preview").waitFor()
  await smart("back").click()
  assert.equal(await composer.inputValue(), account)
  assert.deepEqual(await run({ action: "memory" }), original)
  assert.equal(requests().length, 0)
  await smart("open").click()
  await smart("profile").selectOption(clientId)
  assert.equal(await smart("compare").count(), 2)
  for (const id of [clientId, namesake]) {
    assert((await smart("profile").locator(`option[value="${id}"]`).textContent()).endsWith(label(id)))
  }
  assert((await smart("memory").locator("label").filter({ hasText: clientText }).innerText()).includes(label(clientId)))
  assert.equal(await page.locator("[data-smart-compare]:checked").count(), 0)
  const select = text => smart("memory").locator("label").filter({ hasText: text }).locator("[data-smart-compare]")
  await select(clientText).check()
  await select(previous).check()
  await smart("profile").selectOption("")
  await smart("profile").selectOption(clientId)
  assert(await select(previous).isChecked())
  assert(!await select(clientText).isChecked())
  await capture("smart-account")
  await smart("inspect").click()
  await smart("preview").waitFor()
  const receipt = await smart("preview").innerText()
  assert((await smart("memory").locator(".smem-heading").innerText()).includes(label(clientId)))
  for (const local of [clientName, clientId.slice(0, 10), namesake.slice(0, 10)]) assert(!receipt.includes(local))
  assert.match(receipt, /gpt-6\.3-astra/)
  assert.match(receipt, /https:\/\/api\.openai\.com/)
  assert.match(receipt, /bytes.*30 days.*£/)
  const [instructions, input] = await smart("preview").locator("pre").allTextContents()
  assert(!instructions.includes(fact.source) && !input.includes(fact.source))
  assert.deepEqual(JSON.parse(input), { message: account, hasClient: true,
    facts: [{ ref: "M1", party: "company", kind: "confirmed", text: previous }] })
  assert.equal(requests().length, 0)
  await smart("send").click()
  const conflict = page.locator('[data-smart-suggestion="conflict"]')
  const tentative = page.locator('[data-smart-suggestion="new"]')
  await conflict.waitFor()
  assert((await conflict.innerText()).includes(previous))
  assert((await conflict.innerText()).includes(fact.source))
  assert((await tentative.innerText()).includes(request))
  assert((await tentative.innerText()).includes(label(clientId)))
  const linked = conflict.locator('[data-smart-target="linked"]')
  assert.equal(await linked.evaluate(link => link.href), href + "?clause=services#checks")
  await tentative.locator('[data-smart-target="client"]').waitFor()
  assert.equal(requests().length, 1)
  assert.equal(requests()[0].input, input)
  assert.equal(requests()[0].instructions, instructions)
  assert.doesNotMatch(await smart("memory").innerText(), /smartMemory\./)
  assert.deepEqual(await run({ action: "memory" }), original)
  assert.deepEqual((await run({ action: "impact", revision: 2 })).tests[0].reasons, [])
  await capture("smart-review")

  const [destination] = await Promise.all([context.waitForEvent("page"), linked.click()])
  await destination.locator("[data-test-open]").waitFor({ timeout: 9000 })
  await destination.close()
  await page.bringToFront()
  await conflict.waitFor()
  assert((await tentative.innerText()).includes(label(clientId)))

  await tentative.locator("[data-smart-review]").click()
  assert.equal(await smart("kind").inputValue(), "hypothetical")
  assert(await smart("save").isDisabled())
  await tentative.getByRole("checkbox").check()
  assert(await smart("save").isEnabled())
  await tentative.getByRole("button", { name: "Cancel", exact: true }).click()
  await tentative.locator("[data-smart-skip]").click()
  await smart("skipped").waitFor()
  await conflict.locator("[data-smart-review]").click()
  assert.equal(await smart("replace").inputValue(), memory.id)
  assert.equal(await smart("text").inputValue(), insurance)
  assert.equal(await smart("source").inputValue(), fact.source)
  assert.equal(await smart("kind").inputValue(), "confirmed")
  const corrected = "We now have insurance for software projects."
  await smart("text").fill(corrected)
  await smart("source").fill("New policy wording")
  await smart("save").click()
  await smart("saved").waitFor()
  const { facts } = await run({ action: "memory" })
  assert.equal(facts.length, 2)
  assert.deepEqual(facts.find(item => item.clientId === clientId), original.facts.find(item => item.clientId === clientId))
  const changed = facts.find(item => item.id === memory.id)
  assert.equal(changed.version, memory.version + 1)
  assert.equal(changed.text, corrected)
  assert.equal(changed.source, "New policy wording")
  assert.deepEqual((await run({ action: "history", test })).runs.map(item => item.definition), [definition])
  await smart("back").click()
  assert.equal(await composer.inputValue(), account)
  assert.equal(await page.locator(".document-chat-messages li").count(), 0)
  assert(!await page.evaluate(() => /software development|New policy wording/.test(JSON.stringify([sessionStorage, localStorage]))))
  await openPanelTab(page, "Checks")
  await page.locator("[data-test-open]").click()
  await page.locator("[data-impact-reasons~=memory]").waitFor()
  await page.locator("[data-memory-newer]").waitFor()
  await page.locator("[data-test-close]").click()
  await openPanelTab(page, "Chat")
  await smart("open").click()
  await smart("profile").selectOption(clientId)
  await select(corrected).check()
  await smart("inspect").click()
  await smart("preview").waitFor()
  await smart("send").click()
  await tentative.locator("[data-smart-review]").click()
  await tentative.getByRole("checkbox").check()
  await tentative.locator("[data-smart-save]").click()
  const saved = tentative.locator("[data-smart-saved]")
  assert((await saved.innerText()).includes(label(clientId)))
  const updated = await run({ action: "memory" })
  assert.deepEqual(updated.facts.filter(item => item.text === request).map(item => item.clientId), [clientId])
  assert(!updated.facts.some(item => item.clientId === namesake))
  await conflict.locator("[data-smart-review]").click()
  await smart("replace").selectOption("")
  assert.equal(await smart("source").inputValue(), "")
  const alternative = "The policy excludes our most recent projects."
  await smart("text").fill(alternative)
  await smart("save").click()
  await conflict.locator("[data-smart-saved]").waitFor()
  const [dashboard] = await Promise.all([
    context.waitForEvent("page"), smart("memory").locator('a[href$="/memory"]').click(),
  ])
  await dashboard.waitForLoadState("load", { timeout: 9000 })
  await dashboard.locator('[data-md-tab="conflicts"]').click({ timeout: 9000 })
  const pair = dashboard.locator('[data-md-conflict="reported"]')
  await pair.waitFor({ timeout: 9000 })
  for (const statement of [corrected, alternative]) assert((await pair.innerText()).includes(statement))
  assert(!(await pair.innerText()).includes("The earlier statement excludes this work."))
  assert.equal(requests().length, 2)
  await dashboard.close()
  await page.bringToFront()
  await smart("back").click()
  await smart("open").click()
  await smart("profile").selectOption(clientId)
  await select(corrected).check()
  await smart("inspect").click()
  await smart("preview").waitFor()
  assert.equal((await run({ action: "forget", ref: ref(changed) })).status, "memory")
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await page.locator("[data-smart-error=stale]").waitFor()
  assert.equal(await smart("send").count(), 0)
  assert.equal(requests().length, 2)
} catch (error) {
  await capture("smart-error")
  console.error(await smart("error").allTextContents())
  throw error
} finally {
  await Promise.all([browser.close(), pool.end()])
}
