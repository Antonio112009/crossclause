// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView, viewButton } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { targetTitle } from "../../../src/lib/contract.ts"
import { chooseInsert } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const releaseSave = Promise.withResolvers()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const title = "Inspection criteria"
const wording = "The parties will record the inspection date."
const item = "Attach the evidence of delivery."
const originalCell = "Pending review"
const revisedCell = "Sent to both parties"
const variable = { id: randomUUID(), name: "Response period", value: "Five synthetic business days" }
const updatedValue = "Seven synthetic business days"

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Document views fixture"))
  assert(await createContract(pool, scope, "Synthetic document views agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const first = draft.order[0]
  const active = draft.order.find(id => targetTitle(id, draft.clauses) === "Acceptance")
  assert(active)
  draft.clauses[first].content = Array.from({ length: 10 }, (_, index) =>
    paragraph(`Fixture paragraph ${index + 1}. ` + "The parties keep a written record of delivery. ".repeat(12)))
  draft.clauses[active].content = [
    paragraph(wording), paragraph(item),
    { type: "table", content: [
      { type: "tableRow", content: [{ type: "tableHeader", content: [paragraph("Evidence status")] }] },
      { type: "tableRow", content: [{ type: "tableCell", content: [paragraph(originalCell)] }] },
    ] },
    { type: "paragraph", content: [{ type: "textVariable", attrs: variable }] },
    { type: "paragraph", content: [{ type: "reference", attrs: { target: first } }] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`
  await page.goto(contract + "?clause=" + active)

  const canvas = page.getByTestId("canvas")
  const editor = canvas.locator(".tiptap")
  const section = canvas.locator(`[data-clause="${active}"]`)
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })

  const saved = () => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const selection = () => editor.evaluate(element => {
    const { from, to } = element.editor.state.selection
    return { from, to }
  })
  const navigationStart = await page.evaluate(() => performance.timeOrigin)
  await section.getByRole("heading", { name: /Acceptance$/ }).waitFor()
  await button(outline, "Rename selected clause").click()
  await outline.getByLabel("Clause title", { exact: true }).fill(title)
  await button(outline, "Save title").click()
  await section.getByRole("heading", { name: /Inspection criteria$/ }).waitFor()
  await outline.getByRole("button", { name: /Inspection criteria$/ }).waitFor()
  await saved()

  await section.getByText(item, { exact: true }).click()
  await button(page, "Bulleted list").click()
  await section.getByRole("listitem").getByText(item, { exact: true }).waitFor()
  const cell = section.getByRole("cell", { name: originalCell, exact: true })
  await cell.locator("p").click()
  await cell.locator("p").selectText()
  await page.keyboard.insertText(revisedCell)
  await section.getByRole("cell", { name: revisedCell, exact: true }).waitFor()
  await chooseInsert(page, "Text variable")
  const variableForm = page.getByRole("dialog", { name: "Insert text variable", exact: true })
  await variableForm.getByLabel("Variable", { exact: true }).selectOption({ label: variable.name })
  await variableForm.getByLabel("New text value", { exact: true }).fill(updatedValue)
  await button(variableForm, "Update all uses").click()
  await section.locator("[data-text-variable]").getByText(updatedValue, { exact: true }).waitFor()
  await saved()
  const before = await readContract(pool, scope)
  assert(before.revision > 2)

  const endpoint = url => url.pathname === new URL(contract).pathname
  const isSave = request => request.method() === "POST" && Boolean(request.headers()["next-action"])
  const pause = async route => {
    if (isSave(route.request())) await releaseSave.promise
    await route.continue()
  }
  await page.route(endpoint, pause)
  const nextSave = page.waitForRequest(request => endpoint(new URL(request.url())) && isSave(request))
  await section.getByText(wording, { exact: true }).selectText()
  await button(page, "Bold").click()
  await section.locator("strong").getByText(wording, { exact: true }).waitFor()
  const selected = await selection()
  assert(selected.from < selected.to)
  await nextSave
  await chooseDocumentView(page, "Read")
  await viewButton(page, "Read").waitFor()
  assert.equal(await editor.getAttribute("contenteditable"), "false")
  assert.equal(await button(page, "Bold").count(), 0)
  assert.deepEqual(await selection(), selected)
  assert.equal((await readContract(pool, scope)).revision, before.revision)
  releaseSave.resolve()
  await saved()
  await page.unroute(endpoint, pause)
  const after = await readContract(pool, scope)
  assert.equal(after.revision, before.revision + 1)

  await chooseDocumentView(page, "Structure")
  await page.getByRole("region", { name: "Contract structure", exact: true })
    .getByRole("button", { name: /Inspection criteria.*1 reference/ }).waitFor()
  await chooseDocumentView(page, "Read")
  assert.deepEqual(await selection(), selected)
  assert.equal(await editor.getAttribute("contenteditable"), "false")
  const scroll = await canvas.evaluate(element => element.scrollTop)
  assert(scroll > 0)
  const openPreview = button(page, "Preview saved contract")
  const preview = page.getByRole("dialog", { name: "Client preview", exact: true })
  await openPreview.click()
  await preview.getByText(`Saved revision ${after.revision}`, { exact: true }).waitFor()
  const client = preview.frameLocator('iframe[title="Saved client document"]')
  await client.getByRole("heading", { name: /Inspection criteria$/ }).waitFor()
  await client.locator("strong").getByText(wording, { exact: true }).waitFor()
  await client.getByRole("listitem").getByText(item, { exact: true }).waitFor()
  await client.getByRole("cell", { name: revisedCell, exact: true }).waitFor()
  await client.getByText(updatedValue, { exact: true }).waitFor()
  assert.equal(await client.getByRole("link", { name: "Clause 1", exact: true }).getAttribute("href"), "#clause-" + first)
  await button(preview, "Close client preview").click()
  await preview.waitFor({ state: "hidden" })
  await viewButton(page, "Read").waitFor()
  assert.deepEqual(await selection(), selected)
  assert.equal(await canvas.evaluate(element => element.scrollTop), scroll)
  await chooseDocumentView(page, "Write")
  await page.waitForFunction(text => document.getSelection()?.toString() === text, wording)
  assert.deepEqual(await selection(), selected)
  assert.equal(await page.evaluate(() => performance.timeOrigin), navigationStart)
  assert.equal((await listContractRevisions(pool, scope)).revisions[0].revision, after.revision)
} finally {
  releaseSave.resolve()
  await Promise.all([browser.close(), pool.end()])
}
