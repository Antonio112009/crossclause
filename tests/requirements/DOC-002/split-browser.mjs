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
  const home = page.url()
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
    { type: "paragraph", content: [
      { type: "text", text: "For the calculation order see " },
      { type: "reference", attrs: { target: "definitions", wording: "the calculation rules", relationship: "precedence" } },
    ] },
  ]
  original.clauses.services.content = [{ type: "paragraph", content: [
    { type: "text", text: "Apply the calculation in " },
    { type: "reference", attrs: { target: "definitions" } },
    { type: "text", text: " and retain the meaning in " },
    { type: "reference", attrs: { target: "definitions", wording: "the original definitions" } },
  ] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const href = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const first = canvas.locator("[data-clause=definitions]")
  await first.getByText(continued.trim(), { exact: true }).waitFor()
  const split = button(page, "Split clause")
  const placeCaret = offset => canvas.locator(".tiptap").evaluate((root, position) => {
    root.editor.commands.setTextSelection(position + 2)
  }, offset)
  await split.waitFor()
  await placeCaret(0)
  await split.and(page.locator("button:disabled")).waitFor()
  await placeCaret(retained.length)
  await split.click()
  const dialog = page.getByRole("dialog", { name: "Split clause", exact: true })
  await dialog.getByText("Review defined-term links separately in the editor.", { exact: true }).waitFor()
  const calculation = dialog.getByRole("checkbox", { name: /Scope of services · link 1.*Apply the calculation/ })
  const definition = dialog.getByRole("checkbox", { name: /Scope of services · link 2.*the original definitions/ })
  const self = dialog.getByRole("checkbox", { name: /Definitions · link 1.*the calculation rules/ })
  assert.equal(await dialog.getByRole("checkbox").count(), 3)
  await calculation.check()
  await self.check()
  await dialog.getByLabel("New clause title").fill("Additional calculation rules")
  await dialog.getByLabel("New clause title").press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.equal((await readContract(pool, scope)).revision, 2)
  await page.keyboard.press("Control+k")
  const search = page.getByRole("searchbox", { name: "Search commands, clauses and tabs", exact: true })
  await search.fill("split clause")
  await search.press("Enter")
  await calculation.check()
  await dialog.getByLabel("New clause title").fill("Additional calculation rules")
  const concurrent = structuredClone(original)
  concurrent.clauses.termination.content.push({ type: "paragraph", content: [{ type: "text", text: "The colleague added a notice period." }] })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: concurrent })).status, "saved")
  await canvas.getByText("The colleague added a notice period.", { exact: true }).waitFor({ state: "attached" })
  await button(dialog, "Split at caret").click()
  await dialog.getByRole("alert").getByText(/The draft changed/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.equal(await first.getByText(continued.trim(), { exact: true }).count(), 1)
  await button(dialog, "Close split dialogue").click()
  await dialog.waitFor({ state: "hidden" })

  await placeCaret(retained.length)
  await split.click()
  assert.equal(await calculation.isChecked(), false)
  assert.equal(await definition.isChecked(), false)
  await calculation.check()
  await self.check()
  await dialog.getByLabel("New clause title").fill("Additional calculation rules")
  await button(dialog, "Split at caret").click()
  await dialog.waitFor({ state: "hidden" })
  const second = canvas.locator("[data-clause]").nth(1)
  await second.getByRole("heading", { name: /Additional calculation rules/ }).waitFor()
  assert.equal(await first.locator(".clause-body").innerText(), retained)
  assert.equal(await second.locator("p > strong").textContent(), continued)
  assert.equal(await second.locator("p").count(), 4)
  const addedId = await second.getAttribute("data-clause")
  assert.match(addedId, /^clause-/)
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const saved = await readContract(pool, scope)
  assert.deepEqual(saved.draft.order.slice(0, 3), ["definitions", addedId, "services"])
  assert.equal(saved.revision, 4)
  assert.deepEqual(references(saved.draft.clauses.acceptance), ["business-day"])
  assert.deepEqual(references(saved.draft.clauses[addedId]), ["services", addedId])
  assert.deepEqual(saved.draft.clauses[addedId].attrs.origins, [{
    operation: "split", clause: addedId, heading: "Additional calculation rules", source: "definitions", sourceHeading: "Definitions",
  }])
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const origins = inspector.getByRole("region", { name: "Clause origins", exact: true })
  await origins.getByText("Additional calculation rules was split from Definitions.", { exact: true }).waitFor()
  await button(origins, "Inspect Definitions").click()
  await inspector.getByRole("heading", { name: "Definitions", exact: true }).waitFor()
  await button(inspector, "Close inspector").click()
  assert.deepEqual(saved.draft.clauses[addedId].content.at(-1).content.at(-1).attrs,
    { target: addedId, wording: "the calculation rules", relationship: "precedence" })
  assert.deepEqual(references(saved.draft.clauses.services), [addedId, "definitions"])
  const services = canvas.locator("[data-clause=services]")
  const sourceLinks = services.locator("[data-reference]")
  assert.deepEqual(await sourceLinks.allTextContents(), ["Clause 2", "the original definitions"])
  assert.equal(await sourceLinks.first().getAttribute("data-reference"), addedId)
  assert.equal(await sourceLinks.last().getAttribute("data-reference"), "definitions")

  await button(page, "Undo").click()
  await first.getByText(continued.trim(), { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const undone = await readContract(pool, scope)
  assert.equal(undone.revision, 5)
  assert.deepEqual(undone.draft, concurrent)
  assert.deepEqual((await readContract(pool, scope, 4)).draft, saved.draft)
  await page.goto(href + "?revision=4")
  await second.getByRole("heading", { name: /Additional calculation rules/ }).waitFor()
  assert.equal(await sourceLinks.first().getAttribute("data-reference"), addedId)
  assert.equal(await split.count(), 0)

  await page.goto(home)
  await page.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(page, "Apply language").click()
  await page.locator("html[lang=ru]").waitFor({ state: "attached" })
  await page.goto(href)
  const russianSplit = button(page, "Разделить пункт")
  await russianSplit.waitFor()
  await placeCaret(retained.length)
  await russianSplit.click()
  const russianDialog = page.getByRole("dialog", { name: "Разделить пункт", exact: true })
  await russianDialog.getByRole("checkbox", { name: /Пункт 2 · Scope of services · ссылка 1.*Apply the calculation/ }).waitFor()
  await button(russianDialog, "Закрыть окно разделения пункта").click()
  assert.equal((await readContract(pool, scope)).revision, 5)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
