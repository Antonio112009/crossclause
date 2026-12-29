// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, saveContract, readContract } from "../../../src/server/contracts.ts"
import { panelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const text = value => ({ type: "text", text: value })
const paragraph = (...content) => ({ type: "paragraph", content })
const clauses = Array.from({ length: 22 }, () => "clause-" + randomUUID())
const source = clauses[10]
const target = clauses[0]
const emptyClause = clauses[20]
const definition = "Notice date means the date the written notice arrives."
const ordinaryText = "The parties keep the records used for the agreed delivery process and give written notice when they change it."
const draft = { order: clauses, clauses: Object.fromEntries(clauses.map((id, index) => [id, {
  type: "doc",
  attrs: { title: id === target ? "Defined dates" : "Provision " + (index + 1) },
  content: id === target ? [paragraph(text(definition))] : id === emptyClause ? [paragraph()] : [
    paragraph(text(ordinaryText)),
    paragraph(text("Send a written notice under "), ...(id === source ? [{ type: "reference", attrs: { target } }] : [])),
    paragraph(text(ordinaryText + " " + ordinaryText)),
  ],
}])) }

try {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Comfortable reading fixture")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Comfortable reading fixture", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic long contract")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const schedule = { ...scope, contractId: randomUUID() }
  const scheduleTitle = "Synthetic reading schedule"
  const scheduleText = "The different delivery deadline starts on Monday."
  assert(await createContract(pool, schedule, scheduleTitle))
  const { draft: scheduleDraft } = await readContract(pool, schedule)
  scheduleDraft.clauses[scheduleDraft.order[0]].content = [paragraph(text(scheduleText))]
  assert.equal((await saveContract(pool, schedule, { requestId: randomUUID(), base: 1, draft: scheduleDraft })).status, "saved")
  await page.goto(contract.replace(contractId, schedule.contractId))
  await page.getByRole("navigation", { name: "Open contracts", exact: true })
    .getByRole("link", { name: scheduleTitle, exact: true }).waitFor()
  const compare = page.getByRole("link", { name: `Compare with ${scheduleTitle} in a new tab`, exact: true })
  const canvas = page.getByTestId("canvas")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const originLink = button(canvas, "Clause 1")
  const selection = () => canvas.evaluate(host => {
    const editor = host.querySelector(".tiptap").editor
    const { from, to, head } = editor.state.selection
    return { from, to, offset: editor.view.coordsAtPos(head).top - host.getBoundingClientRect().top }
  })

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(contract + "?clause=" + source)
    const sourceSection = canvas.locator('[data-clause="' + source + '"]')
    await sourceSection.getByRole("heading", { name: /Provision 11$/ }).waitFor()
    await page.waitForFunction(id => {
      const current = document.querySelector('.outline-item[aria-current="location"]')?.textContent
      return !!current && current.includes(id)
    }, "Provision 11")
    if (width === 1440) {
      await button(page, "Toggle inspector").press("Enter")
      await inspector.waitFor({ state: "hidden" })
    }
    await sourceSection.locator(".clause-body p").first().evaluate(element => {
      const host = element.closest(".canvas")
      const editor = element.closest(".tiptap").editor
      const start = editor.view.posAtDOM(element, 0)
      editor.commands.setTextSelection({ from: start + 5, to: start + 30 })
      host.scrollTop += element.getBoundingClientRect().top - host.getBoundingClientRect().top - 180
    })
    const before = await selection()
    assert(before.offset > 0 && before.offset < 300 && before.to > before.from)

    await chooseDocumentView(page, "Read", "keyboard")
    await canvas.locator('.tiptap[contenteditable="false"]').waitFor()
    await outline.waitFor({ state: "hidden" })
    await inspector.waitFor({ state: "hidden" })
    const during = await selection()
    assert.equal(during.from, before.from)
    assert.equal(during.to, before.to)
    assert(Math.abs(during.offset - before.offset) <= 2, "Read should retain the selected line at " + width + " px")

    const openInspector = button(page, "Toggle inspector")
    await openInspector.press("Enter")
    const closeInspector = button(inspector, "Close inspector")
    await closeInspector.waitFor()
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Close inspector")
    await page.keyboard.press("Shift+Tab")
    assert(await panelTab(page, "Clause").evaluate(element => element === document.activeElement))
    await page.keyboard.press("End")
    assert(await panelTab(page, "Checks").evaluate(element => element === document.activeElement))
    await page.keyboard.press("Tab")
    await page.keyboard.press("Tab")
    const runCheck = button(inspector, "Check saved revision")
    assert(await runCheck.evaluate(element => element === document.activeElement))
    await page.keyboard.press("Enter")
    const finding = inspector.getByRole("link", { name: "Open 21. Provision 21 in revision 2", exact: true })
    await finding.waitFor()
    await inspector.getByText("Empty clause", { exact: true }).waitFor()
    assert.equal(new URL(await finding.getAttribute("href"), origin).searchParams.get("clause"), emptyClause)
    await page.keyboard.press("Escape")
    await inspector.waitFor({ state: "hidden" })
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Toggle inspector")
    assert.deepEqual(await selection(), during)

    const popup = page.waitForEvent("popup")
    await compare.press("Enter")
    const comparison = await popup
    comparison.setDefaultTimeout(7500)
    await comparison.setViewportSize({ width, height: 900 })
    await comparison.getByRole("region", { name: "Synthetic long contract", exact: true }).getByText(definition, { exact: true }).waitFor()
    await comparison.getByRole("region", { name: scheduleTitle, exact: true }).getByText(scheduleText, { exact: true }).waitFor()
    assert.equal(await comparison.locator("body").evaluate(body => body.scrollWidth), width)
    assert.equal(new URL(comparison.url()).searchParams.get("right")?.split("?").at(-1), "revision=2")
    await comparison.close()
    assert.deepEqual(await selection(), during)

    const toggle = button(page, "Toggle outline")
    await toggle.press("Enter")
    await outline.waitFor()
    assert.equal(await outline.evaluate(node => getComputedStyle(node).position), "absolute")
    await outline.getByRole("button", { name: /Provision 11$/ }).press("Escape")
    assert.equal(await toggle.evaluate(node => node === document.activeElement), true)
    await outline.waitFor({ state: "hidden" })

    await originLink.press("Enter")
    await inspector.getByText(definition, { exact: true }).waitFor()
    assert.equal(await inspector.evaluate(node => getComputedStyle(node).position), "absolute")
    await toggle.press("Enter")
    await inspector.waitFor({ state: "hidden" })
    await outline.waitFor()
    assert.equal(await originLink.getAttribute("data-inspecting"), null)
    await outline.getByRole("button", { name: /Provision 11$/ }).press("Escape")
    await outline.waitFor({ state: "hidden" })
    await originLink.press("Enter")
    await inspector.getByText(definition, { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await inspector.waitFor({ state: "hidden" })
    await page.waitForFunction(id => document.activeElement?.dataset.reference === id, target)
    await chooseDocumentView(page, "Write", "keyboard")
    await canvas.locator('.tiptap[contenteditable="true"]').waitFor()
    await outline.waitFor()
    await inspector.waitFor({ state: "hidden" })
    const after = await selection()
    assert.deepEqual({ from: after.from, to: after.to }, { from: before.from, to: before.to })
    assert(Math.abs(after.offset - before.offset) <= 2, "Write should restore the selected line at " + width + " px")
    assert.equal(await canvas.locator(".tiptap").evaluate(element => element === document.activeElement), true)
  }
  const phone = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true,
    storageState: await page.context().storageState() })
  phone.setDefaultTimeout(7500)
  await phone.goto(contract + "?clause=" + source)
  const phoneCanvas = phone.getByTestId("canvas")
  const phoneClause = phoneCanvas.locator(`[data-clause="${source}"]`)
  const phoneInspector = phone.getByRole("complementary", { name: "Reference inspector", exact: true })
  await phoneClause.getByRole("heading", { name: /Provision 11$/ }).waitFor()
  await chooseDocumentView(phone, "Read", "touch")
  await phoneCanvas.locator('.tiptap[contenteditable="false"]').waitFor()
  const phoneLink = button(phoneClause, "Clause 1")
  await phoneLink.scrollIntoViewIfNeeded()
  const phonePosition = await phoneCanvas.evaluate(element => element.scrollTop)
  await phoneLink.tap()
  await phoneInspector.getByText(definition, { exact: true }).waitFor()
  const bounds = await phoneInspector.boundingBox()
  assert(bounds && bounds.x >= 0 && bounds.width + bounds.x <= 360)
  await button(phoneInspector, "Close inspector").tap()
  await phoneInspector.waitFor({ state: "hidden" })
  await phone.waitForFunction(id => document.activeElement?.dataset.reference === id, target)
  assert.equal(await phoneCanvas.evaluate(element => element.scrollTop), phonePosition)
  assert.equal(await phoneCanvas.locator(".tiptap").getAttribute("contenteditable"), "false")
  await phone.close()

  assert.equal((await readContract(pool, scope)).revision, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
