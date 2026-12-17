// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"
import { Pool } from "pg"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Contract lists project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Contract lists project", exact: true }).waitFor()
  const project = page.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic list agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [first, second, third] = draft.order
  const action = "Read the linked terms."
  const explanation = "Use the version dated at the top."
  draft.clauses[first].content = [{ type: "paragraph", content: [
    { type: "text", text: action, marks: [{ type: "bold" }] },
    { type: "reference", attrs: { target: second } },
    { type: "footnote", attrs: { text: explanation } },
  ] }]
  draft.clauses[second].content = [{ type: "paragraph", content: [{ type: "reference", attrs: { target: first } }] }]
  draft.clauses[third].content = [{ type: "orderedList", attrs: { start: 4, type: "A" }, content: [
    { type: "listItem", content: [paragraph("First ordered list item.")] },
    { type: "listItem", content: [paragraph("Second ordered list item.")] },
  ] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const href = `${project}/contracts/${scope.contractId}`
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const firstClause = canvas.locator(`[data-clause="${first}"]`)
  const secondClause = canvas.locator(`[data-clause="${second}"]`)
  await outline.getByRole("button", { name: /Engagement and main agreement$/ }).click()
  await button(page, "Bulleted list").click()
  await firstClause.locator("ul > li").getByText(action, { exact: true }).waitFor()
  await firstClause.locator("ul > li strong").getByText(action, { exact: true }).waitFor()
  await firstClause.locator("ul > li:first-child > p").first().evaluate(paragraph => {
    const editor = paragraph.closest(".tiptap").editor
    const endOfItem = editor.view.posAtDOM(paragraph, paragraph.childNodes.length)
    editor.view.focus()
    editor.commands.setTextSelection(endOfItem)
  })
  await page.keyboard.press("Enter")
  await firstClause.locator("ul > li:nth-child(2) > p").first().waitFor()
  await page.keyboard.insertText("Keep a written record.")
  await firstClause.locator("ul > li:nth-child(2)").getByText("Keep a written record.", { exact: true }).waitFor()
  await page.keyboard.press("Tab")
  const nested = firstClause.locator("ul > li > ul > li")
  await nested.getByText("Keep a written record.", { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  await nested.getByText("Keep a written record.", { exact: true }).waitFor()
  const inspector = page.getByRole("complementary", { name: "Reference inspector" })
  await button(firstClause, "Footnote 1").click()
  await inspector.getByRole("heading", { name: "Footnote 1", exact: true }).waitFor()
  await inspector.getByText(explanation, { exact: true }).waitFor()
  await button(inspector, "Close inspector").click()
  await secondClause.locator(`[data-reference="${first}"]`).click()
  await inspector.locator("ul > li > ul > li").getByText("Keep a written record.", { exact: true }).waitFor()
  await inspector.getByText(explanation, { exact: false }).waitFor()

  await button(page, "Preview saved contract").click()
  const modal = page.getByRole("dialog", { name: "Client preview" })
  const print = modal.frameLocator('iframe[title="Saved client document"]')
  await print.locator("ul > li > ul > li").getByText("Keep a written record.", { exact: true }).waitFor()
  await print.locator('ol[start="4"][type="A"]').getByText("Second ordered list item.").waitFor()
  await print.getByText(explanation, { exact: true }).waitFor()
  await button(modal, "Close client preview").click()

  const download = page.waitForEvent("download")
  await button(page, "Download DOCX draft").click()
  const file = await (await download).path()
  const xml = execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8" })
  const numbering = execFileSync("unzip", ["-p", file, "word/numbering.xml"], { encoding: "utf8" })
  assert.match(xml, /<w:ilvl w:val="1"\/>/)
  assert.match(xml, /<w:hyperlink[^>]* w:anchor=/)
  assert.match(xml, /<w:footnoteReference w:id="1"\/>/)
  assert.match(numbering, /<w:numFmt w:val="bullet"\/>/)
  assert.match(numbering, /<w:numFmt w:val="upperLetter"\/>/)
  assert.match(numbering, /<w:start w:val="4"\/>/)
  const stored = await readContract(pool, scope)
  assert.deepEqual(stored.draft.order, draft.order)
  assert.equal(stored.draft.clauses[first].content[0].type, "bulletList")
  assert.equal(stored.draft.clauses[third].content[0].attrs.start, 4)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
