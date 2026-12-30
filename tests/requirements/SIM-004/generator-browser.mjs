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
import { journal, scenario } from "./generator-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })
const catalogueNote = "PrivateCatalogueMarker for a previous delivery."
const description = "A vendor missed a data handback and the recipient could not demonstrate delivery."
const wording = "Data handback requires a signed receipt."

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const blocked = []
  await context.route("**/*", route => {
    const request = route.request()
    if (new URL(request.url()).origin !== origin) blocked.push("external browser request")
    else if ([request.url(), request.postData(), ...Object.values(request.headers())].some(value => value?.includes("PrivateCatalogueMarker"))) {
      blocked.push("catalogue note submitted")
    } else return route.continue()
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const dialog = page.getByRole("dialog", { name: "Company experience", exact: true })
  const action = name => button(dialog, name)
  const field = (role, name) => dialog.getByRole(role, { name, exact: true })
  async function open() {
    await openPanelTab(page, "Checks")
    await button(page.locator(".inspector"), "Company experience").click()
    await dialog.waitFor()
  }
  async function privateDraft() {
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    for (const value of [catalogueNote, description, scenario.wording]) assert(!stored.includes(value))
    assert.deepEqual(blocked, [])
  }

  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const owner = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: organisation.split("/").at(-1) }
  const source = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const project = "Private amber studio"
  const contract = "Private archive agreement"
  const heading = "Confidential lantern schedule"
  const note = "Confidential margin discussions"
  const text = "The copper lanterns are delivered separately."
  assert(await createProject(pool, owner, source.projectId, project))
  assert(await createContract(pool, source, contract))
  const clause = "clause-" + randomUUID()
  const content = { type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const draft = { order: [clause], clauses: { [clause]: content } }
  assert.equal((await saveContract(pool, source, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert(await createClauseNote(pool, source, { id: randomUUID(), revision: 2, clause, reason: "note", body: note }))
  assert(await saveAiPolicy(pool, owner, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question"], projectIds: [source.projectId],
    maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const report = () => manageCompanyExperience(pool, source, { action: "read", revision: 2 })
  await page.goto(organisation + "/projects/" + source.projectId + "/contracts/" + source.contractId)
  await open()
  await action("New check").click()
  await field("textbox", "Incident note").fill(catalogueNote)
  await action("Generate with AI").click()
  const brief = field("textbox", "Anonymised situation")
  assert.equal(await brief.inputValue(), "")
  await brief.fill("The recipient was invoices@example.test and the total was £100.")
  assert(await action("Preview request").isDisabled())
  await brief.fill(description)
  await action("Preview request").click()
  const preview = dialog.locator("[data-generator-preview]")
  await preview.waitFor()
  const terms = await preview.innerText()
  assert(terms.includes("https://api.openai.com") && terms.includes("gpt-6.3-astra"))
  assert.match(terms, /£\d+\.\d{2}/)
  await preview.locator("summary").click()
  const [instructions, input] = await preview.locator("pre").allTextContents()
  assert(instructions.trim())
  assert.equal(input, JSON.stringify({ description }))
  await preview.locator("summary").click()
  const excluded = [catalogueNote, note, text, heading, clause, project, contract,
    ...Object.values(source), "Browser Fixture Studio", "owner@example.test"]
  for (const value of excluded) assert(!instructions.includes(value))
  await privateDraft()
  assert.deepEqual(requests(), [])
  await action("Confirm and generate").click()

  const editor = dialog.locator("[data-custom-editor]")
  await editor.waitFor()
  const sent = requests()
  assert.equal(sent.length, 1)
  const [{ method, url, redirect, payload }] = sent
  assert.deepEqual([method, url, redirect], ["POST", "https://api.openai.com/v1/responses", "error"])
  assert.equal(payload.model, "gpt-6.3-astra")
  assert.deepEqual([payload.instructions, payload.input], [instructions, input])
  assert(terms.replaceAll(",", "").includes(String(Buffer.byteLength(JSON.stringify(payload)))))
  assert.equal(payload.store, false)
  assert.deepEqual(payload.tools, [])
  for (const value of excluded) assert(!JSON.stringify(payload).includes(value))
  const charged = await readAiPolicy(pool, owner)
  assert(charged.spentPence > 0 && charged.reservedPence === 0)
  for (const [label, value] of [["Title", scenario.title], ["Event", scenario.event],
    ["Risk", scenario.risk], ["Suggested wording", scenario.wording]]) {
    assert.equal(await editor.getByRole("textbox", { name: label, exact: true }).inputValue(), value)
  }

  const reviewed = field("checkbox", "Reviewed for sharing")
  assert(!(await reviewed.isChecked()))
  await reviewed.check()
  await field("textbox", "Suggested wording").fill("Handback is arranged on request.")
  await editor.locator("[data-wording-warning]").waitFor()
  await field("textbox", "Suggested wording").fill(wording)
  await editor.locator("[data-wording-warning]").waitFor({ state: "detached" })
  assert(!(await reviewed.isChecked()), "Editing the draft must invalidate the previous sharing decision")
  await action("Test on saved revision").click()
  await dialog.locator("[data-trial-status=missing]").getByText(scenario.criteria[0].question, { exact: true }).waitFor()
  assert.equal((await readContract(pool, source)).revision, 2)
  assert.deepEqual((await report()).rules, [])
  await privateDraft()
  assert(await action("Activate check").isDisabled())
  await reviewed.check()
  await action("Activate check").click()
  assert(await action("Confirm activation").isDisabled())
  await field("checkbox", "Confirm scope").check()
  await action("Confirm activation").click()
  const active = dialog.locator('[data-experience-rule][data-topic=custom][data-version="1"][data-state=active]')
  await active.waitFor()
  const id = await active.getAttribute("data-experience-rule")
  assert(id)
  const approved = { ...scenario, wording }
  const published = await report()
  assert.deepEqual(published.rules, [{ id, version: 1, state: "active", topic: "custom",
    custom: approved, safeguards: ["first"], scope: "all" }])
  assert.deepEqual(published.findings, [])
  assert.equal((await readContract(pool, source)).revision, 2)

  // This project has no model permission. The approved rule must still run locally.
  const target = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, target.projectId, "Operations"))
  assert(await createContract(pool, target, "Transfer services"))
  const address = organisation + "/projects/" + target.projectId + "/contracts/" + target.contractId
  await page.goto(address)
  const result = async (revision, status) => {
    const item = dialog.locator('[data-experience-result="' + id + '"][data-revision="' + revision + '"][data-status="' + status + '"]')
    await item.waitFor()
    const visible = await item.textContent()
    for (const value of [scenario.title, scenario.risk, scenario.event, wording, ...scenario.triggers,
      scenario.criteria[0].question, ...scenario.criteria[0].phrases]) assert(visible.includes(value))
    for (const value of [catalogueNote, description, scenario.wording]) assert(!visible.includes(value))
    return item
  }
  await open()
  assert.equal(await action("Generate with AI").count(), 0)
  await result(1, "missing")
  await action("Close company experience").click()
  const body = page.getByTestId("canvas").locator(".clause-body")
  const paragraph = body.locator("p")
  await paragraph.click()
  await paragraph.selectText()
  await page.keyboard.insertText(wording)
  await body.getByText(wording, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).locator("time.saved-at").waitFor()
  const saved = await readContract(pool, target)
  assert.equal(saved.revision, 2)
  await open()
  const matched = await result(2, "matched")
  assert.equal(await matched.locator("a").evaluate(link => link.href), address + "?revision=2&clause=" + saved.draft.order[0])
  await field("spinbutton", "Results for revision").fill("1")
  await action("Show revision").click()
  await result(1, "missing")
  await privateDraft()
  assert.deepEqual(requests(), sent)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, charged.spentPence)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(organisation + "/projects/" + source.projectId + "/contracts/" + source.contractId)
  await openPanelTab(page, "Проверки")
  await button(page.locator(".inspector"), "Опыт компании").click()
  const ru = page.getByRole("dialog", { name: "Опыт компании" })
  await button(ru, "Создать с ИИ").click()
  const sentence = "Поставщик вернул архив, но не смог доказать, что клиент получил все файлы."
  const situation = ru.getByRole("textbox", { name: "Обезличенная ситуация" })
  await situation.fill(sentence)
  await button(ru, "Посмотреть запрос").click()
  await ru.locator("[data-generator-preview]").waitFor()
  await page.setViewportSize({ width: 900, height: 1024 })
  assert.equal(await situation.inputValue(), sentence)
  assert(await ru.locator(".experience-body").evaluate(body => body.scrollWidth <= body.clientWidth))
  await situation.fill("Клиент не подтвердил получение.")
  assert.equal(await ru.getByRole("button", { name: "Подтвердить и создать" }).count(), 0)
  await page.keyboard.press("Escape")
  await ru.waitFor({ state: "detached" })
  assert.deepEqual(requests(), sent)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
