// SPDX-License-Identifier: AGPL-3.0-only
import { viewButton } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { newContractTable } from "../../../src/lib/contract-tables.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { changeContractLetterhead, createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const extension = await mkdtemp(join(tmpdir(), "crossclause-zoom-"))
let browser
const background = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor)

try {
  await writeFile(join(extension, "manifest.json"), JSON.stringify({
    name: "Crossclause fixture zoom", version: "1.0.0", manifest_version: 3, background: { service_worker: "zoom.js" },
  }))
  await writeFile(join(extension, "zoom.js"), "chrome.runtime.onInstalled.addListener(() => {})\n")
  browser = await chromium.launchPersistentContext("", { channel: "chromium", viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] })
  const zoomWorker = browser.serviceWorkers()[0] ?? await browser.waitForEvent("serviceworker", { timeout: 7500 })
  const [page] = browser.pages()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const title = "Synthetic agreement with a detailed service schedule"
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic long-form review project"))
  assert(await createContract(pool, scope, title))
  const draft = structuredClone(readDraft(null))
  const wording = "Completion means the customer has received the completed work, checked the delivery record and agreed which items meet the stated conditions."
  const heading = "Completed delivery"
  draft.clauses.definitions.attrs = { title: heading }
  draft.clauses.definitions.content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  draft.clauses.services.content = [{ type: "paragraph", content: [
    { type: "text", text: "The table applies after " },
    { type: "reference", attrs: { target: "definitions", wording: "completed delivery" } },
  ] }, newContractTable(7, 8, true, Array.from({ length: 7 }, (_, row) =>
    Array.from({ length: 8 }, (_, column) => `${row === 0 ? "Requirement" : "Service item"} ${column + 1}`))) ]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const letterheadId = randomUUID()
  const brand = "Synthetic Review Studio"
  const brandColour = "#1e4f71"
  const details = { ...plainLetterhead, name: "Synthetic print identity", heading: brand, colour: brandColour }
  assert.equal(await saveLetterhead(pool, scope, { id: letterheadId, base: 0, requestId: randomUUID(), details }), "saved")
  assert.equal((await changeContractLetterhead(pool, scope, { base: 2, requestId: randomUUID(),
    selection: { id: letterheadId, version: 1 } })).revision, 3)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), name: "Checked layout", revision: 3 })
  assert(snapshot)
  const contract = `${organisation}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const otherId = randomUUID()
  assert(await createContract(pool, { ...scope, contractId: otherId }, "Second open agreement"))
  await page.goto(contract.replace(scope.contractId, otherId))
  await page.getByRole("navigation", { name: "Open contracts", exact: true }).getByRole("link", { name: "Second open agreement", exact: true }).waitFor()
  await page.goto(contract + "?clause=services")
  await page.getByRole("heading", { name: title, exact: true, level: 1 }).waitFor()
  const canvas = page.getByTestId("canvas")
  const documentTab = page.getByRole("navigation", { name: "Open contracts", exact: true })
    .getByRole("link", { name: title, exact: true })
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const clause = outline.locator('[aria-current="location"]')
  const toggleOutline = page.getByRole("button", { name: "Toggle outline", exact: true })
  const reference = canvas.getByRole("button", { name: "completed delivery", exact: true })
  const inspector = page.locator(".inspector")
  const activeTab = page.locator('.contract-tabs [data-active="true"]')
  const paper = canvas.locator(".paper")

  for (const [width, height, zoom] of [[1440, 900, 1], [820, 850, 1], [1440, 900, 2]]) {
    await page.setViewportSize({ width, height })
    await page.bringToFront()
    const attained = await zoomWorker.evaluate(async newZoom => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      await chrome.tabs.setZoom(tab.id, newZoom)
      return chrome.tabs.getZoom(tab.id)
    }, zoom)
    assert(Math.abs(attained - zoom) < 0.01)
    await page.waitForFunction(expected => Math.abs(window.innerWidth - expected) <= 1, width / zoom)
    const layoutWidth = await page.evaluate(() => window.innerWidth)
    assert.equal(await documentTab.getAttribute("aria-current"), "page")
    assert(await documentTab.evaluate(tab => Number(getComputedStyle(tab).fontWeight) >= 600))
    await viewButton(page, "Write").waitFor()
    const needsOutline = !(await outline.isVisible())
    if (needsOutline) await toggleOutline.click()
    assert.match(await clause.textContent(), /Scope of services/)
    assert(await clause.evaluate(item => Number(getComputedStyle(item).fontWeight) >= 600))
    assert.equal(await background(page.locator("body")), "rgb(232, 242, 251)")
    assert.equal(await background(paper), "rgb(255, 255, 255)")
    for (const control of [activeTab, clause, viewButton(page, "Write")]) {
      assert.equal(await background(control), "rgb(219, 234, 254)")
    }
    if (needsOutline) await toggleOutline.click()
    await canvas.getByRole("table").waitFor()
    assert.equal(await canvas.getByRole("columnheader").count(), 8)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert(overflow <= 1, `Document overflows the ${width}px viewport by ${overflow}px`)
    await page.keyboard.press("Tab")
    await reference.focus()
    assert(await reference.evaluate(element => element.matches(":focus-visible") &&
      getComputedStyle(element).outlineStyle !== "none" && parseFloat(getComputedStyle(element).outlineWidth) >= 1))
    await reference.press("Enter")
    await inspector.getByText(wording, { exact: true }).waitFor()
    const bounds = await inspector.boundingBox()
    assert(bounds && bounds.x >= -1 && bounds.x + bounds.width <= layoutWidth + 1, `Inspector overflow at ${layoutWidth}px`)
    await page.keyboard.press("Escape")
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "completed delivery")
  }
  await page.getByRole("button", { name: "Dark appearance", exact: true }).click()
  await page.locator('.workspace[data-appearance="dark"]').waitFor()
  assert.equal(await background(activeTab), "rgb(46, 68, 102)")
  assert.equal(await background(paper), "rgb(255, 255, 255)")
  await page.goto(contract + `/versions/${snapshot.id}/print/content`)
  await page.emulateMedia({ media: "print" })
  await page.getByText(brand, { exact: true }).waitFor()
  for (const item of [page.locator(".letterhead-line"), page.getByRole("heading", { level: 1, name: title, exact: true })]) {
    assert.equal(await item.evaluate(element => getComputedStyle(element).color), "rgb(30, 79, 113)")
  }
  assert.equal(await background(page.locator("main")), "rgb(255, 255, 255)")
} finally {
  await Promise.all([browser?.close(), pool.end()])
  await rm(extension, { recursive: true, force: true })
}
