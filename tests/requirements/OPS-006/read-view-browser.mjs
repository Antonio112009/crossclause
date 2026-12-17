// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveContract, readContract } from "../../../src/server/contracts.ts"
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
const definition = "Notice date means the date the written notice arrives."
const ordinaryText = "The parties keep the records used for the agreed delivery process and give written notice when they change it."
const draft = { order: clauses, clauses: Object.fromEntries(clauses.map((id, index) => [id, {
  type: "doc",
  attrs: { title: id === target ? "Defined dates" : "Provision " + (index + 1) },
  content: id === target ? [paragraph(text(definition))] : [
    paragraph(text(ordinaryText)),
    paragraph(text("Send a written notice under "), ...(id === source ? [{ type: "reference", attrs: { target } }] : [])),
    paragraph(text(ordinaryText + " " + ordinaryText)),
  ],
}])) }

try {
  const page = await browser.newPage()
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
      await button(page, "Toggle inspector").click()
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

    await button(page, "Read").press("Enter")
    await canvas.locator('.tiptap[contenteditable="false"]').waitFor()
    await outline.waitFor({ state: "hidden" })
    await inspector.waitFor({ state: "hidden" })
    const during = await selection()
    assert.equal(during.from, before.from)
    assert.equal(during.to, before.to)
    assert(Math.abs(during.offset - before.offset) <= 2, "Read should retain the selected line at " + width + " px")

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
    await button(page, "Write").press("Enter")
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
  await button(phone, "Read").tap()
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
