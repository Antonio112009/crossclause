// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, attack, exchange, journal, question, summary } from "./attack-fixture.mjs"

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
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Campaign launch"))
  assert(await createContract(pool, scope, "Creative services agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  const note = "Private background on the client"
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: note }))
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const proposals = async () => (await readClauseProposals(pool, scope, { clause: order[0] })).entries
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId)
  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  const open = button(page.locator(".document-actions"), "Chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const textbox = name => chat.getByRole("textbox", { name, exact: true })
  const preview = chat.locator("[data-review-preview][data-attack-preview]")
  const report = chat.locator("[data-agreement-review][data-attack-profile=nonPayment]")
  const finding = report.locator("[data-review-finding][data-kind=risk]")
  const example = exchange()
  const [edit] = example.edits
  const debate = { ...example.dispute, risk: example.risk, question: example.question }
  async function reviewInput(expected) {
    await button(chat, "Preview request").click()
    const inspect = preview.getByText("Inspect the exact text", { exact: true })
    await inspect.click()
    const input = await preview.locator("details").filter({ hasText: "Inspect the exact text" }).locator("p").last().innerText()
    assert.deepEqual(JSON.parse(input), { question, agreement, attack: expected })
    await inspect.click()
    return input
  }

  async function checkExchange() {
    await report.getByText(summary, { exact: true }).waitFor()
    assert.equal(await report.locator("[data-protected-party]").innerText(), attack.protectedParty)
    assert.equal(await report.locator("[data-opponent]").innerText(), attack.opponent)
    assert.match(await report.locator("[data-focus-label]").innerText(), /1\. Payment/)
    assert.deepEqual(await finding.locator("[data-review-evidence] blockquote").allTextContents(),
      example.evidence.map(item => item.quote))
    const argumentRoles = await finding.locator("[data-exchange=claim], [data-exchange=defence], [data-exchange=reply]")
      .evaluateAll(nodes => nodes.map(node => [node.dataset.exchange, node.querySelector("dt bdi").textContent]))
    assert.deepEqual(argumentRoles, [["claim", "Client"], ["defence", "Supplier"], ["reply", "Client"]])
    for (const [key, text] of Object.entries(debate)) {
      const part = finding.locator(`[data-dispute="${key}"]`)
      await part.waitFor()
      assert.equal(await part.innerText(), text)
    }
    assert.equal(await finding.locator("[data-review-edit] del").innerText(), edit.original)
    assert.equal(await finding.locator("[data-review-edit] ins").innerText(), edit.replacement)
  }

  await page.getByTestId("canvas").getByText(agreement[0].text, { exact: true }).first().click()
  await open.click()
  await button(chat, "Tools").click()
  await chat.getByRole("menuitem", { name: "Attack My Contract", exact: true }).click()
  const profile = chat.getByRole("combobox", { name: "Opponent profile" })
  const protectedParty = textbox("Protected party")
  const opponent = textbox("Opponent")
  await profile.selectOption("neutral")
  await protectedParty.fill("Client")
  await opponent.fill("Client")
  await textbox("Your request").fill(question)
  assert(await button(chat, "Preview request").isDisabled())
  await opponent.fill("Supplier")
  await chat.getByRole("checkbox", { name: "Focus on active clause", exact: true }).check()
  await reviewInput({ profile: "neutral", protectedParty: "Client", opponent: "Supplier", focus: "1" })
  await button(chat, "Swap roles").click()
  await preview.waitFor({ state: "hidden" })
  assert.equal(await protectedParty.inputValue(), "Supplier")
  assert.equal(await opponent.inputValue(), "Client")
  await profile.selectOption(attack.profile)
  const input = await reviewInput(attack)
  assert.deepEqual(requests(), [])
  await button(preview, "Send to OpenAI").click()
  await checkExchange()
  await button(finding, "Simulate this dispute").click()
  const simulation = page.getByRole("dialog", { name: "Dispute simulation", exact: true })
  await simulation.waitFor()
  for (const [name, value] of [["Claimant", attack.opponent], ["Respondent", attack.protectedParty],
    ["Dispute", debate.event], ["Shared facts", ""], ["Assumptions", ""], ["Available evidence", ""]]) {
    assert.equal(await simulation.getByRole("textbox", { name, exact: true }).inputValue(), value)
  }
  await page.keyboard.press("Escape")
  await simulation.waitFor({ state: "hidden" })
  const sent = requests()
  assert.equal(sent.length, 1)
  const [{ method, url, redirect, payload }] = sent
  assert.deepEqual([method, url, redirect], ["POST", "https://api.openai.com/v1/responses", "error"])
  assert.equal(payload.model, "gpt-6.3-astra")
  assert.equal(payload.input, input)
  assert.deepEqual(payload.tools, [])
  assert.equal(payload.store, false)
  for (const excluded of [note, ...order, scope.contractId]) assert(!JSON.stringify(payload).includes(excluded))
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > 0 && charged.reservedPence === 0)
  assert.deepEqual(await proposals(), [])

  await page.reload()
  await open.click()
  await checkExchange()
  await button(finding, "Accept all edits").click()
  assert.equal((await readContract(pool, scope)).revision, 2)
  await button(finding, "Confirm acceptance").click()
  await finding.getByText("Applied in revision 3", { exact: true }).waitFor()
  const revised = await readContract(pool, scope)
  assert.equal(revised.revision, 3)
  const expected = structuredClone(clauses)
  expected[order[0]].content[0].content[0].text = agreement[0].text.replace(edit.original, edit.replacement)
  assert.deepEqual(revised.draft.clauses, expected)
  const team = await proposals()
  assert.deepEqual(team.map(item => [item.status, item.original, item.replacement]), [["accepted", edit.original, edit.replacement]])
  for (const omitted of [question, summary, attack.profile, ...Object.values(debate)]) assert(!JSON.stringify(team).includes(omitted))

  await page.reload()
  await open.click()
  await checkExchange()
  assert.equal(await finding.getAttribute("data-status"), "accepted")
  assert.equal(await button(finding, "Accept all edits").count(), 0)
  await button(report, "Reuse scenario").click()
  assert.equal(await profile.inputValue(), attack.profile)
  assert.equal(await protectedParty.inputValue(), attack.protectedParty)
  assert.equal(await opponent.inputValue(), attack.opponent)
  assert.equal(await textbox("Your request").inputValue(), question)
  assert.equal(await preview.count(), 0)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, charged.spentPence)
  const address = page.url()
  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(address)
  await button(page.locator(".document-actions"), "Чат").click()
  const russian = page.locator("[data-agreement-review][data-attack-profile=nonPayment]")
  await button(russian, "Повторить сценарий").waitFor()
  await russian.getByText("Неплательщик", { exact: true }).waitFor()
  assert.equal(await russian.locator("[data-dispute=defence]").innerText(), debate.defence)
  assert.match(await russian.locator("[data-exchange=defence] dt").innerText(), /Защита.*Supplier/)
  assert.deepEqual(requests(), sent)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
