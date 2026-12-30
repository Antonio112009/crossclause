// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const protection = "The Client must not use the work before payment."
const exposure = "The Client may use the work before payment."
const button = (root, name) => root.getByRole("button", { name, exact: true })

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    external.push(url.origin)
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
  assert(await createProject(pool, scope, scope.projectId, "Design studio"))
  assert(await createContract(pool, scope, "Creative services agreement"))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  for (const [base, text] of [[1, protection], [2, exposure]]) {
    const payment = { type: "doc", attrs: { title: "Use before payment" },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
    const draft = { order: ["payment"], clauses: { payment } }
    assert.equal((await saveContract(pool, scope, { base, draft, requestId: randomUUID() })).revision, base + 1)
  }
  await page.goto(contract)
  const launch = button(page.locator(".inspector"), "Scenario checks")
  const dialog = page.getByRole("dialog", { name: "Scenario checks", exact: true })
  const field = (role, name) => dialog.getByRole(role, { name, exact: true })
  const baseline = field("spinbutton", "Compare with revision")
  const automatic = field("checkbox", "Recheck after saving")
  const row = dialog.locator("[data-scenario=unpaid]")
  const result = dialog.locator("[data-scenario-result=unpaid]")
  async function open() {
    await openPanelTab(page, "Checks")
    await launch.click()
    await dialog.waitFor()
  }
  async function checkEvidence(side, revision, text) {
    const protectedUse = text === protection
    const reading = result.locator(`[data-reading="${side}"]`)
    assert.equal(await reading.getAttribute("data-coverage"), protectedUse ? "protected" : "exposed")
    const evidence = reading.locator(`[data-evidence="${protectedUse ? "protection" : "exposure"}"]`)
    assert.equal(await evidence.locator("blockquote").textContent(), text)
    assert.equal(await evidence.locator("a").evaluate(link => link.href), contract + "?revision=" + revision + "&clause=payment")
  }
  async function checkReport(revision, text, change) {
    await dialog.locator(`[data-scenario-result=unpaid][data-revision="${revision}"][data-change="${change}"]`).waitFor()
    assert.equal(await result.getAttribute("data-baseline"), "2")
    assert.equal(await result.getAttribute("data-reason"), change === "new" ? "adverse" : "unchanged")
    await checkEvidence("before", 2, protection)
    await checkEvidence("after", revision, text)
  }
  async function edit(text, revision) {
    await button(dialog, "Close scenario checks").click()
    if (revision === 4) {
      assert.equal(await page.locator('.inspector [role="tab"][id$="-checks"] .inspector-tab-count').innerText(), "1")
    }
    const paragraph = page.getByTestId("canvas").locator('[data-clause="payment"] .clause-body p')
    await paragraph.evaluate(node => {
      const editor = node.closest(".tiptap").editor
      const from = editor.view.posAtDOM(node, 0)
      const to = editor.view.posAtDOM(node, node.childNodes.length)
      editor.view.focus()
      editor.commands.setTextSelection({ from, to })
    })
    // Ten rapid insertions should produce just one confirmed revision.
    await page.keyboard.type(text.slice(0, 9))
    await page.keyboard.insertText(text.slice(9))
    await page.getByTestId("canvas").getByText(text, { exact: true }).first().waitFor()
    await page.getByRole("status").filter({ hasText: /^Saved/ }).locator("time.saved-at").waitFor()
    const saved = await readContract(pool, scope)
    assert.equal(saved.revision, revision)
    assert.equal(saved.draft.clauses.payment.content[0].content[0].text, text)
    await open()
  }

  await openPanelTab(page, "Checks")
  await button(page.locator(".inspector"), "Check saved revision").focus()
  await page.keyboard.press("Tab")
  const privateTests = button(page.locator(".inspector"), "Contract tests")
  assert(await privateTests.evaluate(element => document.activeElement === element))
  await page.keyboard.press("Enter")
  const privateDialog = page.getByRole("dialog", { name: "Contract tests", exact: true })
  await privateDialog.locator("[data-test-name]").waitFor()
  await page.keyboard.press("Escape")
  await privateDialog.waitFor({ state: "hidden" })
  assert(await privateTests.evaluate(element => document.activeElement === element))
  await page.keyboard.press("Tab")
  assert(await launch.evaluate(element => document.activeElement === element))
  await page.keyboard.press("Enter")
  await dialog.waitFor()
  assert.equal(await baseline.inputValue(), "2")
  assert.equal(await automatic.isChecked(), false)
  assert.equal(await dialog.locator("[data-scenario]").count(), 10)
  await field("combobox", "Protected party").selectOption("supplier")
  await button(dialog, "Clear selection").click()
  const search = field("searchbox", "Search scenarios")
  await search.fill("unpaid")
  await row.getByRole("checkbox").check()
  await row.getByRole("button").click()
  const applies = field("combobox", "Applies to this agreement")
  assert.equal(await applies.inputValue(), "unknown")
  await button(dialog, "Run this check").click()
  await dialog.locator("[data-scenario-result=unpaid][data-change=unverified]").waitFor()
  await applies.selectOption("yes")
  await search.clear()
  assert.equal(await dialog.locator("[data-scenario] input:checked").count(), 1)
  await button(dialog, "Run selected").click()
  await checkReport(3, exposure, "new")
  assert.equal((await result.locator("[data-reading=before] mark").allTextContents()).join(" ").trim(), "must not")
  assert.equal((await result.locator("[data-reading=after] mark").allTextContents()).join("").trim(), "may")
  const clause = field("combobox", "Affected clause")
  await clause.selectOption("payment")
  assert.equal(await dialog.locator("[data-scenario]").count(), 1)
  await row.waitFor()
  await clause.selectOption("")

  await edit(protection, 4)
  assert.equal(await dialog.getAttribute("data-stale"), "true")
  assert.equal(await dialog.getAttribute("data-affected"), "1")
  await checkReport(3, exposure, "new")
  await button(dialog, "Run selected").click()
  await checkReport(4, protection, "steady")
  assert.equal(await dialog.getAttribute("data-stale"), "false")

  await automatic.check()
  await edit(exposure, 5)
  await checkReport(5, exposure, "new")
  assert.equal(await dialog.getAttribute("data-stale"), "false")
  assert.equal(await automatic.isChecked(), true)
  const history = field("combobox", "Previous checks")
  assert.equal(await history.locator("option:not([disabled])").count(), 4)
  await history.selectOption("2")
  await checkReport(3, exposure, "new")
  assert.equal(await dialog.getAttribute("data-stale"), "true")
  assert.equal(await automatic.isChecked(), false)
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })

  await page.goto(origin + "/workspace/" + scope.organisationId + "/search")
  await page.getByRole("searchbox", { name: "Words or quoted phrase" }).fill('"restrict use before payment"')
  await button(page, "Search").click()
  const item = page.locator("[data-catalogue-scenario=unpaid]")
  await item.locator("summary").click()
  assert.match(await item.innerText(), /restrict use before payment/)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(contract)
  await openPanelTab(page, "Проверки")
  await button(page.locator(".inspector"), "Проверка сценариев").click()
  const russian = page.getByRole("dialog", { name: "Проверка сценариев", exact: true })
  await russian.locator("[data-scenario=unpaid] button").click()
  await russian.getByRole("combobox", { name: "Относится к этому договору" }).selectOption("yes")
  await button(russian, "Проверить все").click()
  await russian.locator("[data-scenario-result=unpaid][data-change=new]").waitFor()
  await page.setViewportSize({ width: 850, height: 900 })
  assert(await russian.evaluate(element => element.scrollWidth <= element.clientWidth + 1))
  assert(await russian.isVisible())
  assert.equal((await readContract(pool, scope)).revision, 5)
  assert.equal((await readAiUsage(pool, scope)).totals.count, 0)
  assert.deepEqual(external, [])
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  for (const text of [protection, exposure]) assert(!storage.includes(text))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
