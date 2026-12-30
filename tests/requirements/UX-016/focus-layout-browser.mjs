// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const desktop = { width: 1600, height: 960 }
  const page = await browser.newPage({ viewport: desktop })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, {
    origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Desktop drafting"))
  assert(await createContract(pool, scope, "Local chat agreement"))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: readDraft(null) })).status, "saved")
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId)

  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  const open = button(page.locator(".document-actions"), "Chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const toggle = button(chat, "Contract and chat")
  const focused = page.locator('.workspace[data-chat-focus="true"]')
  const menu = page.locator(".workspace > .workspace-menu")
  const outline = page.locator(".outline-pane")
  const canvas = page.getByTestId("canvas")
  const editor = canvas.locator(".tiptap")
  const selection = () => editor.evaluate(node => node.editor.state.selection.toJSON())
  const inspector = page.locator(".inspector")
  const divider = page.getByRole("separator", { name: "Resize reference inspector", exact: true })
  async function width(pixels) {
    await page.locator(`.inspector-resize[aria-valuenow="${pixels}"]`).waitFor()
    const panel = await inspector.boundingBox()
    const sheet = await canvas.boundingBox()
    assert.equal(panel.width, pixels)
    assert(sheet.width > 0 && sheet.x + sheet.width <= panel.x + 1 && panel.x + panel.width <= desktop.width)
  }
  await editor.waitFor()
  await menu.waitFor()
  await outline.getByRole("button", { name: /Fees and payment$/ }).click()
  await page.waitForFunction(node => node.editor.isFocused && node.editor.state.selection.$head.node(1).attrs.id === "payment",
    await editor.elementHandle())
  await page.keyboard.press("Shift+ArrowRight")
  await page.waitForFunction(node => !node.editor.state.selection.empty, await editor.elementHandle())
  const before = await selection()
  await open.click()
  const draft = "What does the payment deadline depend on?"
  await composer.fill(draft)
  assert.equal(await toggle.getAttribute("aria-pressed"), "false")
  await divider.press("Home")
  await width(256)
  const tabs = inspector.getByRole("tablist")
  assert.equal(await tabs.getByRole("tab").count(), 4)
  assert(await tabs.evaluate(row => row.scrollWidth <= row.clientWidth))
  assert(await inspector.evaluate(panel => panel.scrollWidth <= panel.clientWidth))
  await divider.press("Enter")
  await width(302)
  await divider.press("ArrowLeft")
  await width(318)
  await toggle.press("Enter")
  await focused.waitFor()
  assert.equal(await toggle.getAttribute("aria-pressed"), "true")
  assert(!await menu.isVisible() && !await outline.isVisible())
  assert.equal(await composer.inputValue(), draft)
  await width(416)
  await divider.press("Home")
  await width(302)
  await divider.press("End")
  await width(520)
  await page.setViewportSize({ width: 1100, height: desktop.height })
  await width(480)
  assert((await canvas.boundingBox()).width >= 620)
  await page.setViewportSize(desktop)
  await width(520)
  await divider.dblclick()
  await width(416)
  const grip = await divider.boundingBox()
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 24, y, { steps: 4 })
  await page.mouse.up()
  await width(440)
  assert.deepEqual(await selection(), before)
  await button(canvas.locator('[data-clause="payment"]'), "Clause 3").press("Enter")
  await inspector.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await button(inspector, "Back").click()
  await composer.waitFor()
  assert.equal(await composer.inputValue(), draft)
  await toggle.click()
  await focused.waitFor({ state: "hidden" })
  assert.equal(await toggle.getAttribute("aria-pressed"), "false")
  await width(318)
  assert(await menu.isVisible() && await outline.isVisible())
  await outline.locator('[aria-current="location"]').getByText("Fees and payment", { exact: true }).waitFor()
  assert.deepEqual(await selection(), before)
  assert.equal(await composer.inputValue(), draft)

  // Only the size preference survives a reload. The next message remains local through the tablet transition.
  await page.reload()
  await width(318)
  await open.click()
  await composer.fill(draft)
  await toggle.click()
  await width(440)
  await page.setViewportSize({ width: 834, height: 1112 })
  await focused.waitFor({ state: "hidden" })
  await divider.waitFor({ state: "hidden" })
  if (!await chat.isVisible()) await open.click()
  await composer.waitFor()
  assert(!await toggle.isVisible())
  assert.equal(await inspector.evaluate(node => getComputedStyle(node).position), "absolute")
  assert.equal(await composer.inputValue(), draft)
  await page.setViewportSize(desktop)
  await width(318)
  assert(await menu.isVisible() && await outline.isVisible())
  // An author who already hid both panels must not be forced to reopen them on exit.
  await page.locator(".workspace-menu-toggle[data-wide]").click()
  await page.locator(".outline-toggle[data-desktop]").click()
  assert(!await menu.isVisible() && !await outline.isVisible())
  await toggle.click()
  await width(440)
  await toggle.click()
  await width(318)
  assert(!await menu.isVisible() && !await outline.isVisible())
  assert.equal((await readContract(pool, scope)).revision, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
