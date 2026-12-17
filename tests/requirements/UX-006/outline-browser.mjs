// SPDX-License-Identifier: AGPL-3.0-only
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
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
  const draft = readDraft(null)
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
} finally {
  await Promise.all([browser.close(), pool.end()])
}
