// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { clauses, description, draft, findings, journal, matches } from "./intelligence-fixture.mjs"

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
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  async function prepare(project, wording) {
    const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1),
      projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, project))
    assert(await createContract(pool, scope, project + " agreement"))
    const order = wording.map(() => "clause-" + randomUUID())
    const blocks = Object.fromEntries(wording.map(({ heading, text }, index) => [order[index], {
      type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    }]))
    const change = { requestId: randomUUID(), base: 1, draft: { order, clauses: blocks } }
    assert.equal((await saveContract(pool, scope, change)).revision, 2)
    return scope
  }
  const source = await prepare("Freight", [{ heading: "Delivery", text: "Collect before the gate closes." }])
  const target = await prepare("Festival", clauses)
  assert(await saveAiPolicy(pool, source, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [source.projectId, target.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const stored = () => withOrganisationRead(pool, source, async client => {
    await client.query(`SELECT set_config('crossclause.playbook_project_id', $1, true),
      set_config('crossclause.playbook_contract_id', $2, true)`, [source.projectId, source.contractId])
    return (await client.query("SELECT FROM crossclause.agent_playbook WHERE sealed IS NOT NULL")).rowCount
  })

  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const book = name => chat.locator("[data-playbook-" + name + "]")
  const ai = name => chat.locator("[data-pi-" + name + "]")
  const unsent = "Review the agreement before the confidential board meeting."
  const local = "Private collection reminder"
  const phrase = "carrier collection window"
  const unrelated = "Unrelated audit playbook"
  async function openLibrary(scope) {
    await page.goto(workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat")
    await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(unsent)
    await chat.locator("[data-plan-open]").click()
    await chat.locator("[data-playbooks-open]").click()
    await book("new").waitFor()
  }
  let spent = 0
  async function approve(index, result) {
    await ai("approve").waitFor()
    const ceiling = Number(await ai("price").getAttribute("data-pence"))
    assert(ceiling > 0)
    const disclosure = chat.locator(".plan-call")
    assert.match(await disclosure.innerText(), /https:\/\/api\.openai\.com/)
    const [instructions, input] = await disclosure.locator("pre").allTextContents()
    assert.equal(requests().length, index)
    await ai("approve").click()
    await result.waitFor()
    const sent = requests()
    assert.equal(sent.length, index + 1)
    assert.equal(sent[index].input, input)
    assert.equal(sent[index].instructions, instructions)
    const ledger = await readAiPolicy(pool, source)
    assert(ledger.spentPence > spent && ledger.spentPence <= spent + ceiling)
    assert.equal(ledger.reservedPence, 0)
    spent = ledger.spentPence
    return JSON.parse(input)
  }

  await openLibrary(source)
  await ai("draft").click()
  await ai("description").fill(description)
  await ai("preview").click()
  const proposal = await approve(0, ai("prepared"))
  assert.deepEqual(Object.keys(proposal).sort(), ["description", "tools"])
  assert.equal(proposal.description, description)
  assert((await ai("prepared").innerText()).includes(draft.name))
  await ai("edit").click()
  assert.equal(await book("name").inputValue(), draft.name)
  assert.equal(await book("client").inputValue(), "")
  assert.equal(await book("pause").inputValue(), draft.pause)
  assert.deepEqual(await ai("criterion").evaluateAll(rows => rows.map(row => row.value)), draft.criteria)
  const name = "Short payment window"
  const criteria = ["All bills must be settled within 14 days of receipt.", draft.criteria[1]]
  await book("name").fill(name)
  await ai("criterion").first().fill(criteria[0])
  // Move on as soon as the rule appears, before the browser paints the next frame.
  await book("add-rule").evaluate(button => {
    const fields = button.closest("section")
    const observer = new MutationObserver(() => {
      const phrase = fields.querySelector("[data-playbook-rule-phrase]")
      if (!phrase) return
      observer.disconnect()
      phrase.dataset.enteredName = String(document.activeElement === fields.querySelector("[data-playbook-rule-name]"))
      phrase.focus()
    })
    observer.observe(fields, { childList: true, subtree: true })
  })
  await book("add-rule").click()
  const focus = await book("rule-phrase").evaluate(async phrase => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return { enteredName: phrase.dataset.enteredName, keptPhrase: document.activeElement === phrase }
  })
  assert.deepEqual(focus, { enteredName: "true", keptPhrase: true })
  assert(await book("save").isDisabled())
  await book("rule-name").fill(local)
  assert(await book("save").isDisabled())
  await book("rule-phrase").fill(phrase)
  assert.equal(await book("rule-name").inputValue(), local)
  assert.equal(await book("rule-phrase").inputValue(), phrase)
  assert.equal(await stored(), 0)
  await book("save").click()
  await book("detail").waitFor()
  assert.equal(await stored(), 1)
  assert.equal(requests().length, 1)

  // Narrow the library before pricing to keep the second playbook out of the request.
  await book("back").click()
  await book("new").click()
  await book("name").fill(unrelated)
  await book("save").click()
  await book("detail").waitFor()
  await openLibrary(target)
  assert.equal(await book("item").count(), 2)
  await book("search").fill(name)
  await ai("recommend").click()
  const selection = await approve(1, ai("match"))
  assert.deepEqual(selection, { candidates: [{ name, goal: draft.goal, contractType: draft.contractType, criteria }], clauses })
  assert((await chat.innerText()).includes(matches[0].reason))
  await ai("match").click()
  await book("detail").waitFor()
  assert((await book("detail").innerText()).includes(name))
  await book("back").click()
  await ai("match").waitFor()
  assert.equal(requests().length, 2)
  await ai("match").click()
  await ai("assess").click()
  const assessment = await approve(2, ai("finding").first())
  assert.deepEqual(assessment, { criteria, role: draft.role, clauses })
  assert.equal(await ai("finding").count(), findings.length)
  for (const { verdict, reason, next, evidence } of findings) {
    const row = chat.locator('[data-pi-finding="' + verdict + '"]')
    const text = await row.textContent()
    assert(text.includes(reason) && text.includes(next))
    for (const { quote } of evidence) assert(text.includes(quote))
  }
  await ai("finding").first().getByRole("button", { name: "Clause 1", exact: true }).click()
  await chat.waitFor({ state: "hidden" })
  await page.getByRole("tab", { name: "Chat", exact: true }).click()
  await ai("finding").first().waitFor()
  assert.equal(requests().length, 3)
  for (const withheld of [local, phrase, unrelated, unsent, source.projectId, target.contractId, "Collect before the gate closes."]) {
    assert(!JSON.stringify(requests()).includes(withheld))
  }
  for (const scope of [source, target]) assert.equal((await readContract(pool, scope)).revision, 2)
  assert.equal(await stored(), 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
