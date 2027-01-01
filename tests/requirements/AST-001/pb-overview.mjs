// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { extension, freight, invoice, issue, journal, requirement } from "./pb-overview-fixture.mjs"

const calls = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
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
  page.setDefaultTimeout(12_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const organisation = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1) }
  // Agreement identifiers are unique within a project. A single selection
  // must not include a second project with the same agreement identifier.
  const contractId = randomUUID()
  async function agreement(name, text) {
    const scope = { ...organisation, projectId: randomUUID(), contractId }
    assert(await createProject(pool, scope, scope.projectId, name))
    assert(await createContract(pool, scope, name + " agreement"))
    const id = "clause-" + randomUUID()
    const clauses = { [id]: { type: "doc", attrs: { title: "Invoices" },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }] } }
    const change = { requestId: randomUUID(), base: 1, draft: { order: [id], clauses } }
    assert.equal((await saveContract(pool, scope, change)).revision, 2)
    return scope
  }
  const services = await agreement("Engineering", invoice)
  const transport = await agreement("Distribution", freight)
  assert(await saveAiPolicy(pool, organisation, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [services.projectId, transport.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  // Save a real private playbook in the editor. Its local rules must never enter the batch.
  await page.goto(workspace + "/projects/" + services.projectId + "/contracts/" + services.contractId + "#chat")
  const book = name => page.locator("[data-playbook-" + name + "]")
  const name = "Supplier terms"
  await page.locator("[data-plan-open]").click()
  await page.locator("[data-playbooks-open]").click()
  await book("new").click()
  await book("name").fill(name)
  await page.getByRole("button", { name: "Add a requirement", exact: true }).click()
  await page.locator("[data-pi-criterion]").fill(requirement)
  await book("add-rule").click()
  await book("rule-name").fill("Board discussion")
  await book("rule-phrase").fill("Private credit policy")
  await book("save").click()
  await book("detail").waitFor()

  const pd = key => page.locator("[data-pd-" + key + "]")
  const pe = key => page.locator("[data-pe-" + key + "]")
  const row = scope => page.locator('[data-pd-row="' + scope.contractId + '"][data-project="' + scope.projectId + '"]')
  const filter = key => page.locator('[data-pd-filter="' + key + '"]')
  const list = async () => {
    await page.goto(workspace + "/playbooks")
    await pd("ready").waitFor()
    assert((await pd("book").textContent()).includes(name))
    await row(services).waitFor()
  }
  const reserved = () => withOrganisationRead(pool, organisation, async client =>
    (await client.query("SELECT coalesce(sum(max_pence),0)::int AS total FROM crossclause.ai_budget_reservation")).rows[0].total)
  async function check(selection) {
    const before = calls().length
    const maxBefore = await reserved()
    for (const [index, { scope }] of selection.entries()) {
      await row(scope).locator("[data-pd-select]").check()
      assert.equal(await page.locator("[data-pd-select]:checked").count(), index + 1)
    }
    await pd("preview").click()
    await pd("confirm").waitFor()
    const ceiling = Number(await pd("cost").getAttribute("data-pence"))
    assert(ceiling > 0)
    const previews = await page.locator(".plan-call").evaluateAll(nodes => nodes.map(node => ({
      destination: node.textContent, parts: [...node.querySelectorAll("pre")].map(pre => pre.textContent),
    })))
    assert.equal(previews.length, selection.length)
    for (const { text } of selection) {
      const expected = { criteria: [requirement], role: "supplier", clauses: [{ clause: "1", heading: "Invoices", text }] }
      const preview = previews.find(({ parts }) => JSON.parse(parts[1]).clauses[0].text === text)
      assert.match(preview.destination, /https:\/\/api\.openai\.com/)
      assert.deepEqual(JSON.parse(preview.parts[1]), expected)
    }
    assert.equal(calls().length, before)
    assert.equal(await reserved(), maxBefore)
    await pd("confirm").click()
    await pd("finished").waitFor()
    const receipt = await pd("finished").textContent()
    const refreshed = page.waitForResponse(response => response.url().includes("/playbooks") && response.request().method() === "POST")
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await (await refreshed).finished()
    await page.locator(".pd:not([hidden])").waitFor()
    assert.equal(await pd("finished").textContent(), receipt)
    const sent = calls().slice(before)
    assert.equal(sent.length, selection.length)
    for (const { parts: [instructions, input] } of previews) {
      assert(sent.some(call => call.instructions === instructions && call.input === input))
    }
    assert.equal(await reserved(), maxBefore + ceiling)
    const policy = await readAiPolicy(pool, organisation)
    assert(policy.spentPence > 0 && policy.spentPence <= maxBefore + ceiling)
    assert.equal(policy.reservedPence, 0)
    await pd("back").click()
    await pd("ready").waitFor()
  }

  await list()
  assert.equal(await pd("row").count(), 2)
  await check([{ scope: services, text: invoice }, { scope: transport, text: freight }])
  await list()
  await filter("weaker").click()
  assert.equal(await pd("row").count(), 0)
  const { draft } = await readContract(pool, services)
  draft.clauses[draft.order[0]].content[0].content[0].text = extension
  assert.equal((await saveContract(pool, services, { requestId: randomUUID(), base: 2, draft })).revision, 3)
  await list()
  await filter("stale").click()
  assert.equal(await pd("row").count(), 1)
  assert.equal(calls().length, 2)
  await check([{ scope: services, text: extension }])
  await list()
  await filter("weaker").click()
  assert.equal(await pd("row").count(), 1)
  await row(services).locator("[data-pd-detail]").click()
  await pd("findings").waitFor()
  const findings = await pd("findings").textContent()
  assert(findings.includes(issue) && findings.includes(extension))

  // Leave the priced proposal undecided and recover the same set from a fresh page.
  await pd("repair").click()
  await pe("approve").waitFor()
  assert.equal(calls().length, 3)
  await pe("approve").click()
  await pe("edit").waitFor()
  const change = await pe("edit").textContent()
  assert(change.includes(extension) && change.includes(invoice))
  assert.equal(calls().length, 4)
  assert.equal((await readContract(pool, services)).revision, 3)
  await list()
  await filter("pending").click()
  assert.equal(await pd("row").count(), 1)
  await row(services).locator("[data-pd-detail]").click()
  await pd("pending").click()
  await pe("edit").waitFor()
  assert.equal(await pe("edit").textContent(), change)
  assert.equal(calls().length, 4)
  assert(!await pe("replay").isChecked())
  await pe("replay").check()
  await pe("accept").click()
  await pe("saved").waitFor()
  assert.equal(calls().length, 5)
  const repaired = await readContract(pool, services)
  assert.equal(repaired.revision, 4)
  assert.equal(repaired.draft.clauses[repaired.draft.order[0]].content[0].content[0].text, invoice)
  assert.equal((await readContract(pool, transport)).revision, 2)
  await list()
  await filter("pending").click()
  assert.equal(await pd("row").count(), 0)

  // The Russian interface sees the recovered result and excludes the archived project.
  assert.equal(await setProjectArchived(pool, transport, 1, true), "saved")
  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.locator("html[lang=ru]").waitFor()
  await page.setViewportSize({ width: 834, height: 1112 })
  await list()
  assert.equal(await pd("row").count(), 1)
  assert.match(await filter("weaker").textContent(), /[а-я]/iu)
  await row(services).locator("[data-pd-detail]").click()
  await pd("findings").waitFor()
  assert((await pd("findings").textContent()).includes(invoice))
  assert.equal(calls().length, 5)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
