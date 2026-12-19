// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView, viewButton } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Outline fixture project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Outline fixture project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic outline contract")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const draft = structuredClone(readDraft(null))
  const longWording = "The Supplier and Customer shall record the service milestones and give written notice of changes in the agreed delivery process. "
  draft.clauses.services.content.push(...Array.from({ length: 10 }, () => ({
    type: "paragraph", content: [{ type: "text", text: longWording.repeat(4) }],
  })))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  await page.goto(contract + "?clause=services")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const canvas = page.getByTestId("canvas")
  const editor = canvas.locator(".tiptap")
  const scopeOfServices = outline.getByRole("button", { name: /Scope of services$/ })
  const first = outline.getByRole("button", { name: /Definitions$/ })
  const last = outline.getByRole("button", { name: /Term and termination$/ })
  const active = query => query.evaluate(node => node === document.activeElement)
  const position = () => editor.evaluate(node => {
    const { from, to } = node.editor.state.selection
    return { from, to }
  })
  await scopeOfServices.waitFor()
  await page.waitForFunction(() => document.querySelector(".outline-item[aria-current='location']")?.textContent.includes("Scope of services"))
  const prior = await position()
  assert.equal(await outline.locator('.outline-item[tabindex="0"]').count(), 1)
  await button(outline, "Add clause").press("Tab")
  const rename = button(outline, "Rename selected clause")
  assert.equal(await active(rename), true)
  await page.keyboard.press("Tab")
  assert.equal(await active(scopeOfServices), true)
  await page.keyboard.press("Home")
  assert.equal(await active(first), true)
  await page.keyboard.press("ArrowDown")
  assert.equal(await active(scopeOfServices), true)
  await page.keyboard.press("End")
  assert.equal(await active(last), true)
  await page.keyboard.press("ArrowUp")
  assert.equal(await active(outline.getByRole("button", { name: /Confidentiality$/ })), true)
  await page.keyboard.press("End")
  assert.equal(await scopeOfServices.getAttribute("aria-current"), "location")
  assert.deepEqual(await position(), prior)
  assert.equal((await readContract(pool, scope)).revision, 2)

  await page.keyboard.press("Enter")
  await page.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
  assert.equal(await last.getAttribute("aria-current"), "location")
  const added = "A later termination detail. "
  await page.keyboard.insertText(added)
  const section = canvas.locator('[data-clause="termination"]')
  await section.locator(".clause-body p").first().filter({ hasText: /^A later termination detail/ }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const after = await readContract(pool, scope)
  assert.equal(after.revision, 3)
  assert.deepEqual(after.draft.order, draft.order)
  assert(after.draft.clauses.termination.content[0].content[0].text.startsWith(added))

  const toggle = button(page, "Toggle outline")
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  await scopeOfServices.click()
  const paragraph = canvas.locator('[data-clause="services"] .clause-body p').nth(5)
  await paragraph.evaluate(element => {
    const host = element.closest(".canvas")
    const editor = element.closest(".tiptap").editor
    const start = editor.view.posAtDOM(element, 0)
    editor.commands.setTextSelection({ from: start + 35, to: start + 120 })
    const line = editor.view.coordsAtPos(start + 120).top
    host.scrollTop += line - host.getBoundingClientRect().top - 180
  })
  const readingPosition = () => canvas.evaluate(host => {
    const editor = host.querySelector(".tiptap").editor
    const offset = editor.view.coordsAtPos(editor.state.selection.head).top - host.getBoundingClientRect().top
    return { offset, width: host.clientWidth }
  })
  const selection = await position()
  const before = await readingPosition()
  assert(before.offset > 100 && before.offset < 250 && selection.to > selection.from)
  assert.equal(await toggle.getAttribute("aria-controls"), await outline.getAttribute("id"))
  assert.equal(await toggle.getAttribute("aria-expanded"), "true")
  await inspector.waitFor()
  await toggle.press("Enter")
  await outline.waitFor({ state: "hidden" })
  await inspector.waitFor()
  assert.equal(await toggle.getAttribute("aria-expanded"), "false")
  assert.equal(await active(toggle), true)
  assert.deepEqual(await position(), selection)
  const expandedCanvas = await readingPosition()
  assert(expandedCanvas.width > before.width, "the canvas uses the space released by the outline")
  assert(Math.abs(expandedCanvas.offset - before.offset) <= 2, "collapsing retains the selected line")

  await toggle.press("Enter")
  await outline.waitFor()
  assert.equal(await toggle.getAttribute("aria-expanded"), "true")
  assert.equal(await scopeOfServices.getAttribute("aria-current"), "location")
  assert.deepEqual(await position(), selection)
  assert(Math.abs((await readingPosition()).offset - before.offset) <= 2, "reopening retains the selected line")
  assert.equal((await readContract(pool, scope)).revision, 3)

  await page.setViewportSize({ width: 820, height: 900 })
  await outline.waitFor()
  await inspector.waitFor({ state: "hidden" })
  const tabletWidth = (await readingPosition()).width
  await toggle.press("Enter")
  await outline.waitFor({ state: "hidden" })
  const bounds = await canvas.evaluate(host => {
    const canvasBounds = host.getBoundingClientRect()
    const workspaceBounds = host.closest(".work-area").getBoundingClientRect()
    return { canvas: canvasBounds.width, workspace: workspaceBounds.width }
  })
  assert.equal(bounds.canvas, bounds.workspace, "the editor occupies the work area apart from its own scrollbar")
  assert((await readingPosition()).width > tabletWidth, "the canvas also widens on a tablet")
  await toggle.press("Enter")
  await outline.waitFor()

  await page.setViewportSize({ width: 640, height: 900 })
  await outline.waitFor({ state: "hidden" })
  assert.equal(await toggle.getAttribute("aria-expanded"), "false")
  await toggle.tap()
  await outline.waitFor()
  assert.equal(await outline.evaluate(node => getComputedStyle(node).position), "absolute")
  assert.equal(await scopeOfServices.getAttribute("aria-current"), "location")
  await last.tap()
  await outline.waitFor({ state: "hidden" })
  assert.equal(await active(editor), true)
  assert.deepEqual(await position(), await section.locator(".clause-body p").first().evaluate(element => {
    const editor = element.closest(".tiptap").editor
    const start = editor.view.posAtDOM(element, 0)
    return { from: start, to: start }
  }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await outline.waitFor()
  assert.equal(await last.getAttribute("aria-current"), "location")

  await chooseDocumentView(page, "Read")
  await outline.waitFor({ state: "hidden" })
  const readingWidth = (await readingPosition()).width
  await toggle.click()
  await outline.waitFor()
  assert.equal(await outline.evaluate(node => getComputedStyle(node).position), "absolute")
  assert.equal((await readingPosition()).width, readingWidth)
  await scopeOfServices.click()
  await outline.waitFor({ state: "hidden" })
  await page.waitForFunction(() => {
    const section = document.querySelector("[data-clause=services]")
    const offset = section.getBoundingClientRect().top - section.closest(".canvas").getBoundingClientRect().top
    return offset >= 0 && offset <= 20
  })
  await viewButton(page, "Read").waitFor()

  const project = contract.split("/contracts/")[0]
  await page.getByRole("link", { name: "Project", exact: true }).click()
  await page.waitForURL(project)
  await page.getByRole("link", { name: "Synthetic outline contract", exact: true }).click()
  await page.waitForURL(contract)
  await canvas.getByText(/^A later termination detail/).waitFor({ state: "attached" })
  assert.equal((await readContract(pool, scope)).revision, 3)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
