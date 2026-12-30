// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const note = "Acme Ltd refused to pay £2300 for extra revisions and rework"
const privateDetails = /\bAcme\b|(?:£|%c2%a3|\\u00a3)2300|refused(?:\s|\+|%20)to(?:\s|\+|%20)pay/iu
const button = (root, name) => root.getByRole("button", { name, exact: true })

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const blocked = []
  await context.route("**/*", route => {
    const request = route.request()
    if (new URL(request.url()).origin !== origin) blocked.push("external request")
    else if ([request.url(), request.postData(), ...Object.values(request.headers())].some(value => value && privateDetails.test(value))) {
      blocked.push("private note in request")
    } else return route.continue()
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const dialog = page.getByRole("dialog", { name: "Company experience", exact: true })
  const field = (role, name) => dialog.getByRole(role, { name, exact: true })
  const action = name => button(dialog, name)
  async function open(summary) {
    await openPanelTab(page, "Checks")
    const inspector = page.locator(".inspector")
    if (summary) {
      await inspector.locator(`[data-experience-summary="${summary.id}"][data-status="${summary.status}"][data-revision="${summary.revision}"]`).waitFor()
    }
    await button(inspector, "Company experience").click()
    await dialog.waitFor()
  }
  async function checkPrivacy() {
    assert.deepEqual(blocked, [])
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    assert(!privateDetails.test(stored))
  }
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const owner = { organisationId: organisation.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const source = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, source.projectId, "Brand identity"))
  assert(await createContract(pool, source, "Design agreement"))
  await page.goto(organisation + "/projects/" + source.projectId + "/contracts/" + source.contractId)
  await open()
  await action("New check").click()
  const incident = field("textbox", "Incident note")
  await incident.fill("A situation we have never seen before.")
  await action("Suggest check").click()
  assert.equal(await field("combobox", "Event").inputValue(), "")
  assert.equal(await action("Activate check").isEnabled(), false)
  await incident.fill(note)
  await action("Suggest check").click()
  assert.equal(await field("combobox", "Event").inputValue(), "rework")
  assert.equal(await field("combobox", "Scope").inputValue(), "all")
  for (const safeguard of ["charge", "approval"]) {
    assert(await dialog.locator('[data-safeguard="' + safeguard + '"] input').isChecked())
  }
  const preview = dialog.locator("[data-experience-preview]")
  await preview.waitFor()
  assert.doesNotMatch(await preview.innerText(), privateDetails)
  const safeguards = await preview.getByRole("listitem").allTextContents()
  assert.equal(safeguards.length, 2)
  await checkPrivacy()
  await action("Activate check").click()
  assert.equal(await action("Confirm activation").isEnabled(), false)
  assert.match(await dialog.innerText(), /Browser Fixture Studio/)
  await field("checkbox", "Confirm scope").check()
  await action("Confirm activation").click()
  const active = dialog.locator('[data-experience-rule][data-topic=rework][data-version="1"][data-state=active]')
  await active.waitFor()
  const id = await active.getAttribute("data-experience-rule")
  assert(id)
  assert.deepEqual(await active.getByRole("listitem").allTextContents(), safeguards)
  assert.doesNotMatch(await dialog.innerText(), privateDetails)
  await checkPrivacy()
  await action("New check").click()
  assert.equal(await incident.inputValue(), "")
  assert.equal((await readContract(pool, source)).revision, 1)

  // The approved check applies to new agreements across the organisation.
  const projectId = randomUUID()
  assert(await createProject(pool, owner, projectId, "Website launch"))
  await page.goto(organisation + "/projects/" + projectId)
  await page.getByLabel("Contract title", { exact: true }).fill("Website services agreement")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const scope = { ...owner, projectId, contractId: contract.split("/").at(-1) }
  const initial = await readContract(pool, scope)
  const clause = initial.draft.order[0]
  const results = revision => dialog.locator('[data-experience-results][data-revision="' + revision + '"]')
  async function result(revision, status) {
    const item = results(revision).locator('[data-experience-result="' + id + '"]')
    await item.waitFor()
    assert.equal(await item.getAttribute("data-status"), status)
    assert.equal(await item.getAttribute("data-version"), "1")
    assert.equal(await item.getAttribute("data-topic"), "rework")
    assert.doesNotMatch(await item.innerText(), privateDetails)
    return item
  }
  async function edit(text, revision) {
    await action("Close company experience").click()
    const body = page.getByTestId("canvas").locator(".clause-body")
    const paragraph = body.locator("p")
    await paragraph.click()
    await paragraph.selectText()
    await page.keyboard.insertText(text)
    await body.getByText(text, { exact: true }).waitFor()
    await page.getByRole("status").filter({ hasText: /^Saved/ }).locator("time.saved-at").waitFor()
    const saved = await readContract(pool, scope)
    assert.equal(saved.revision, revision)
    assert.equal(saved.draft.clauses[clause].content[0].content[0].text, text)
  }

  await open({ id, revision: 1, status: "missing" })
  const missing = await result(1, "missing")
  assert.match(await missing.locator("[data-missing=charge]").innerText(), /Which work costs extra/)
  assert.match(await missing.locator("[data-missing=approval]").innerText(), /approve this in writing/)
  await edit("Additional revisions require prior written approval and are charged separately.", 2)
  await open({ id, revision: 2, status: "matched" })
  const matched = await result(2, "matched")
  assert.equal(await matched.locator("[data-missing]").count(), 0)
  assert.equal(await matched.locator("a").evaluate(link => link.href), contract + "?revision=2&clause=" + clause)

  await action("Rule library").click()
  await button(active, "Withdraw check").click()
  await action("Confirm withdrawal").click()
  await dialog.locator('[data-experience-rule="' + id + '"][data-state=withdrawn][data-version="2"]').waitFor()
  await edit("Additional revisions are available on request.", 3)
  await page.reload()
  await open()
  await results(3).waitFor()
  assert.equal(await results(3).locator("[data-experience-result]").count(), 0)
  for (const [revision, status] of [[1, "missing"], [2, "matched"]]) {
    await field("spinbutton", "Results for revision").fill(String(revision))
    await action("Show revision").click()
    await result(revision, status)
  }
  await checkPrivacy()
  assert.equal((await readAiUsage(pool, owner)).totals.count, 0)
  assert.equal((await readContract(pool, scope)).revision, 3)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(contract)
  await openPanelTab(page, "Проверки")
  await button(page.locator(".inspector"), "Опыт компании").click()
  const translated = page.getByRole("dialog", { name: "Опыт компании" })
  await translated.getByRole("spinbutton", { name: "Результаты для версии" }).fill("1")
  await button(translated, "Показать версию").click()
  await translated.getByText("Какие работы оплачиваются отдельно и как стороны согласуют их стоимость?").waitFor()
  await button(translated, "Новая проверка").click()
  await translated.getByRole("textbox", { name: "Описание случая" }).fill("Клиент отказался оплачивать дополнительные правки.")
  await button(translated, "Предложить проверку").click()
  await translated.getByRole("heading", { name: "Неоплаченные доработки" }).waitFor()
  await page.setViewportSize({ width: 900, height: 1024 })
  await translated.getByRole("heading", { name: "Неоплаченные доработки" }).waitFor()
  assert(await translated.locator(".experience-body").evaluate(body => body.scrollWidth <= body.clientWidth))
  await page.keyboard.press("Escape")
  await translated.waitFor({ state: "detached" })
} finally {
  await Promise.all([browser.close(), pool.end()])
}
