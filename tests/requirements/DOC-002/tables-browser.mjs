// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { addClause } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { placeCaretAtEnd } from "../../browser/caret.mjs"
import { chooseInsert } from "../../browser/contract-page.mjs"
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
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Table fixture project"))
  assert(await createContract(pool, scope, "Synthetic table agreement"))
  const original = await readContract(pool, scope)
  const [clause] = original.draft.order
  const target = "clause-" + randomUUID()
  const draft = addClause(original.draft, clause, target, "Inspection definitions")
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  const canvas = page.getByTestId("canvas")
  const paragraph = canvas.locator('.clause-body > p').first()
  await paragraph.click()
  await page.keyboard.insertText("The milestones follow.")
  await page.keyboard.press("Enter")
  await page.keyboard.press("/")
  const menu = page.getByRole("dialog", { name: "Insert at cursor", exact: true })
  await menu.getByLabel("Search insertion commands", { exact: true }).fill("table")
  await page.keyboard.press("Enter")
  const form = page.getByRole("dialog", { name: "Insert table", exact: true })
  await form.getByLabel("Rows", { exact: true }).fill("2")
  await form.getByLabel("Columns", { exact: true }).fill("2")
  await button(form, "Insert").click()
  const table = canvas.getByRole("table")
  await table.waitFor()
  assert.equal(await table.getByRole("row").count(), 2)
  assert.equal(await table.getByRole("columnheader").count(), 2)
  await page.keyboard.insertText("Evidence")
  await table.getByRole("cell").first().click()
  const evidence = "Acorn acceptance evidence"
  await page.keyboard.insertText(evidence)
  const option = page.locator(".table-options > summary")
  const commands = page.getByRole("group", { name: "Table commands", exact: true })
  await option.click()
  await button(commands, "Insert row below").click()
  assert.equal(await table.getByRole("row").count(), 3)
  await page.keyboard.press("ControlOrMeta+z")
  assert.equal(await table.getByRole("row").count(), 2)
  await option.click()
  await button(commands, "Insert column to the right").click()
  assert.equal(await table.getByRole("columnheader").count(), 3)
  await table.getByRole("cell").nth(1).click()
  await option.click()
  await button(commands, "Remove column").click()
  assert.equal(await table.getByRole("columnheader").count(), 2)
  await table.getByText(evidence, { exact: true }).waitFor()

  await table.getByRole("cell").last().click()
  await option.click()
  await button(commands, "Insert row below").click()
  const newRow = table.getByRole("row").nth(2)
  await newRow.getByRole("cell").first().click()
  await option.click()
  await button(commands, "Remove row").click()
  await newRow.waitFor({ state: "hidden" })

  const linkedCell = table.getByRole("cell").last()
  await linkedCell.click()
  await button(page, "Insert clause reference").click()
  const referenceForm = page.getByRole("dialog", { name: "Insert clause reference", exact: true })
  await referenceForm.getByLabel("Destination clause", { exact: true }).selectOption(target)
  await button(referenceForm, "Insert reference").click()
  const reference = linkedCell.getByRole("button", { name: "Clause 2", exact: true })
  await reference.waitFor()
  assert.equal(await reference.getAttribute("data-reference"), target)
  await chooseInsert(page, "Text variable")
  const variableForm = page.getByRole("dialog", { name: "Insert text variable", exact: true })
  await variableForm.getByLabel("Variable name", { exact: true }).fill("Inspection fee")
  await variableForm.getByLabel("Text value", { exact: true }).fill("GBP 42")
  await button(variableForm, "Insert variable").click()
  await linkedCell.getByText("GBP 42", { exact: true }).waitFor()
  await paragraph.click()
  await canvas.getByRole("textbox", { name: "Agreement text" }).evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/html", '<table><tbody><tr><td colspan="2"><p>Unsupported pasted grid</p></td></tr></tbody></table>')
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }))
  })
  assert.equal(await canvas.getByText("Unsupported pasted grid", { exact: true }).count(), 0)
  const footnote = "Synthetic evidence attached to a table cell."
  await placeCaretAtEnd(table.getByText(evidence, { exact: true }))
  await chooseInsert(page, "Footnote")
  const noteForm = page.getByRole("dialog", { name: "Add footnote", exact: true })
  await noteForm.getByLabel("Footnote text").fill(footnote)
  await button(noteForm, "Insert footnote").click()
  await button(table, "Footnote 1").click()
  await page.getByRole("complementary", { name: "Reference inspector", exact: true }).getByText(footnote, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  await table.getByRole("cell", { name: /Acorn acceptance evidence/ }).waitFor()
  await button(table, "Footnote 1").waitFor()
  const latest = await readContract(pool, scope)
  assert.equal(latest.draft.clauses[clause].content.at(-1).type, "table")

  await button(page, "Preview saved contract").click()
  const preview = page.getByRole("dialog", { name: "Client preview", exact: true })
  const print = preview.frameLocator('iframe[title="Saved client document"]')
  await print.getByRole("table").getByRole("columnheader", { name: "Evidence", exact: true }).waitFor()
  await print.getByRole("cell", { name: /Acorn acceptance evidence/ }).waitFor()
  await print.getByText(footnote, { exact: true }).waitFor()
  await print.getByRole("table").getByRole("link", { name: "Clause 2", exact: true }).waitFor()
  await print.getByRole("table").getByText("GBP 42", { exact: false }).waitFor()
  await button(preview, "Close client preview").click()

  const download = page.waitForEvent("download")
  await button(page, "Download DOCX draft").click()
  const path = await (await download).path()
  const xml = execFileSync("unzip", ["-p", path, "word/document.xml"], { encoding: "utf8" })
  assert.match(xml, /<w:tbl>/)
  assert.match(xml, /<w:tblHeader/)
  assert.match(xml, /Acorn acceptance evidence/)
  assert.match(xml, /GBP 42/)
  assert.match(xml, /<w:hyperlink\b[^>]*w:anchor="cc_/)
  assert.match(xml, /<w:footnoteReference/)
  assert.match(execFileSync("unzip", ["-p", path, "word/footnotes.xml"], { encoding: "utf8" }), /Synthetic evidence attached to a table cell/)

  await page.goto(workspace + "/search")
  await page.getByLabel("Words or quoted phrase").fill('"Acorn acceptance evidence"')
  await button(page, "Search").click()
  await page.getByRole("region", { name: "Clauses", exact: true }).getByRole("link", { name: /Introduction/ }).waitFor()

  await page.goto(contract)
  await table.getByRole("cell", { name: /Acorn acceptance evidence/ }).click()
  await option.click()
  await button(commands, "Remove table").click()
  await table.waitFor({ state: "hidden" })
  await canvas.getByText("The milestones follow.", { exact: true }).waitFor()

  await paragraph.click()
  await chooseInsert(page, "Table")
  await form.getByLabel("Rows", { exact: true }).fill("2")
  await form.getByLabel("Columns", { exact: true }).fill("2")
  await form.getByRole("checkbox", { name: "First row contains headings", exact: true }).uncheck()
  await button(form, "Insert").click()
  await table.getByRole("cell").nth(3).waitFor()
  assert.equal(await table.getByRole("columnheader").count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
