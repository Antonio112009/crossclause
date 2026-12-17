// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(), contractId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createProject(pool, scope, scope.projectId, "Variables project"))
  assert(await createContract(pool, scope, "Synthetic variables agreement", { id: "sow", version: 1 }))
  const href = workspace + `/projects/${scope.projectId}/contracts/${scope.contractId}`
  const { draft } = await readContract(pool, scope)
  const [first, second] = draft.order
  const name = "Delivery contact"
  const value = "Synthetic Duty Officer"
  const canvas = page.getByTestId("canvas")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const form = page.getByRole("dialog", { name: "Insert text variable", exact: true })

  await page.goto(href)
  await outline.getByRole("button", { name: /Engagement and main agreement$/ }).click()
  await canvas.locator(`[data-clause="${first}"] .clause-body p`).first().click()
  await page.keyboard.press("/")
  const menu = page.getByRole("dialog", { name: "Insert at cursor", exact: true })
  await menu.getByLabel("Search insertion commands", { exact: true }).fill("variable")
  await page.keyboard.press("Enter")
  await form.getByLabel("Variable name", { exact: true }).fill(name)
  await form.getByLabel("Text value", { exact: true }).fill(value)
  await button(form, "Insert variable").click()
  const firstToken = canvas.locator(`[data-clause="${first}"] [data-text-variable]`)
  await firstToken.getByText(value, { exact: true }).waitFor()
  const id = await firstToken.getAttribute("data-text-variable")

  await outline.getByRole("button", { name: /Scope and deliverables$/ }).click()
  await button(page, "Insert text variable").click()
  await form.getByLabel("Variable", { exact: true }).selectOption({ label: name })
  await form.getByText("Current value · " + value, { exact: true }).waitFor()
  await button(form, "Insert variable").click()
  const secondToken = canvas.locator(`[data-clause="${second}"] [data-text-variable="${id}"]`)
  await secondToken.getByText(value, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  await firstToken.waitFor()
  await secondToken.waitFor()
  assert.equal(await firstToken.getAttribute("data-text-variable"), id)
  const saved = await readContract(pool, scope)
  const valueOf = clause => saved.draft.clauses[clause].content[0].content[0].attrs
  assert.deepEqual(valueOf(first), { id, name, value })
  assert.deepEqual(valueOf(second), { id, name, value })

  await button(page, "Preview saved contract").click()
  const preview = page.getByRole("dialog", { name: "Client preview", exact: true })
  const print = preview.frameLocator('iframe[title="Saved client document"]')
  await print.getByText(value, { exact: true }).first().waitFor()
  assert.equal(await print.getByText(value, { exact: true }).count(), 2)
  assert.equal(await print.getByText(name, { exact: true }).count(), 0)
  await button(preview, "Close client preview").click()

  const download = page.waitForEvent("download")
  await button(page, "Download DOCX draft").click()
  const path = await (await download).path()
  const word = execFileSync("unzip", ["-p", path, "word/document.xml"], { encoding: "utf8" })
  assert.equal(word.split(value).length - 1, 2)
  assert(!word.includes(name))

  await page.goto(workspace + "/search")
  await page.getByLabel("Words or quoted phrase").fill('"Synthetic Duty Officer"')
  await button(page, "Search").click()
  const matches = page.getByRole("region", { name: "Clauses", exact: true })
  await matches.getByRole("link", { name: /Engagement and main agreement/ }).waitFor()
  await matches.getByRole("link", { name: /Scope and deliverables/ }).waitFor()

  const snapshotName = "Before updating the contact"
  await page.goto(href + "/versions")
  await page.getByLabel("Snapshot name for revision " + saved.revision, { exact: true }).fill(snapshotName)
  await button(page, "Save snapshot").click()
  const original = page.getByRole("link", { name: "Open snapshot " + snapshotName, exact: true })
  await original.waitFor()
  const snapshot = await original.getAttribute("href")

  await page.goto(href)
  await outline.getByRole("button", { name: /Scope and deliverables$/ }).click()
  await button(page, "Insert text variable").click()
  await form.getByLabel("Variable", { exact: true }).selectOption({ label: name })
  const uses = form.getByRole("list", { name: "Current uses" })
  await uses.getByText(/^1\. Engagement and main agreement$/).waitFor()
  await uses.getByText(/^2\. Scope and deliverables$/).waitFor()
  const revised = "Updated Synthetic Contact"
  await form.getByLabel("New text value", { exact: true }).fill(revised)
  assert(await button(form, "Insert variable").isDisabled())
  await button(form, "Update all uses").click()
  for (const token of [firstToken, secondToken]) await token.getByText(revised, { exact: true }).waitFor()
  await button(page, "Undo").click()
  for (const token of [firstToken, secondToken]) await token.getByText(value, { exact: true }).waitFor()
  await button(page, "Redo").click()
  for (const token of [firstToken, secondToken]) await token.getByText(revised, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  for (const token of [firstToken, secondToken]) await token.getByText(revised, { exact: true }).waitFor()
  await page.goto(new URL(snapshot, origin).href)
  for (const token of [firstToken, secondToken]) await token.getByText(value, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
