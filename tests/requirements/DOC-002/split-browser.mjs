// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft, references } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const retained = "Business Day means a banking day."
const continued = " The following rules apply."

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const scope = {
    organisationId: new URL(organisation).pathname.split("/")[2],
    actorId,
    projectId: randomUUID(),
    contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for clause splits"))
  assert(await createContract(pool, scope, "Synthetic split agreement"))
  const original = readDraft(null)
  original.clauses.definitions.content = [
    { type: "paragraph", content: [
      { type: "text", text: retained },
      { type: "text", text: continued, marks: [{ type: "bold" }] },
    ] },
    { type: "paragraph" },
    { type: "paragraph", content: [{ type: "reference", attrs: { target: "services" } }] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const href = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const first = canvas.locator("[data-clause=definitions]")
  await first.getByText(continued.trim(), { exact: true }).waitFor()
  const split = button(page, "Split clause")
  await page.waitForFunction(() => document.querySelector('button[aria-label="Split clause"]')?.disabled, null)
  await canvas.locator(".tiptap").evaluate((root, offset) => {
    root.editor.commands.setTextSelection(offset + 2)
  }, retained.length)
  await split.click()
  const dialog = page.getByRole("dialog", { name: "Split clause", exact: true })
  await dialog.getByText(/Existing references still open the original clause/).waitFor()
  await dialog.getByLabel("New clause title").fill("Additional calculation rules")
  await dialog.getByLabel("New clause title").press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.equal((await readContract(pool, scope)).revision, 2)
  await page.keyboard.press("Control+k")
  const search = page.getByRole("searchbox", { name: "Search commands, clauses and tabs", exact: true })
  await search.fill("split clause")
  await search.press("Enter")
  await dialog.getByLabel("New clause title").fill("Additional calculation rules")
  await button(dialog, "Split at caret").click()
  await dialog.waitFor({ state: "hidden" })
  const second = canvas.locator("[data-clause]").nth(1)
  await second.getByRole("heading", { name: /Additional calculation rules/ }).waitFor()
  assert.equal(await first.locator(".clause-body").innerText(), retained)
  assert.equal(await second.locator("p > strong").textContent(), continued)
  assert.equal(await second.locator("p").count(), 3)
  const addedId = await second.getAttribute("data-clause")
  assert.match(addedId, /^clause-/)
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const saved = await readContract(pool, scope)
  assert.deepEqual(saved.draft.order.slice(0, 3), ["definitions", addedId, "services"])
  assert.deepEqual(references(saved.draft.clauses.acceptance), ["business-day"])
  assert.deepEqual(references(saved.draft.clauses[addedId]), ["services"])

  await button(page, "Undo").click()
  await first.getByText(continued.trim(), { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  assert.deepEqual((await readContract(pool, scope)).draft.order, original.order)
  assert.deepEqual((await readContract(pool, scope, 3)).draft.order, saved.draft.order)
  await page.goto(href + "?revision=3")
  await second.getByRole("heading", { name: /Additional calculation rules/ }).waitFor()
  assert.equal(await split.count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
