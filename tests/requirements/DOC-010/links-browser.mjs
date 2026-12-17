// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  const button = name => page.getByRole("button", { name, exact: true })
  const saved = () => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const choose = name => outline.getByRole("button", { name: new RegExp(`${name}$`) })
  const canvas = page.getByTestId("canvas")
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const dialog = page.getByRole("dialog", { name: "Insert clause reference", exact: true })
  const section = name => canvas.locator(".clause").filter({ has: page.getByRole("heading", { name: new RegExp(`${name}$`) }) })
  const introduction = section("Introduction")
  const paragraph = introduction.locator(".clause-body p")

  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Reference authoring project")
  await button("Create project").click()
  await page.getByRole("heading", { name: "Reference authoring project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic SLA agreement")
  await button("Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  await button("Add clause").click()
  await page.getByLabel("Clause title", { exact: true }).fill("Definitions")
  await button("Add").click()
  await section("Definitions").getByRole("heading", { name: /Definitions$/ }).waitFor()
  await choose("Definitions").click()
  const definition = "Service Level Agreement means the response commitments in this contract."
  await page.keyboard.insertText(definition)
  await section("Definitions").getByText(definition, { exact: true }).waitFor()
  await saved()
  await choose("Introduction").click()
  const input = "Check SLA before raising an incident. See "
  await page.keyboard.insertText(input)
  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    const from = editor.view.posAtDOM(node, 0) + node.textContent.indexOf("SLA")
    editor.commands.setTextSelection({ from, to: from + 3 })
  })
  await button("Insert clause reference").click()
  await dialog.getByLabel("Destination clause", { exact: true }).selectOption({ label: "2. Definitions" })
  assert(await dialog.getByRole("checkbox", { name: "Keep “SLA” as the link text", exact: true }).isChecked())
  await dialog.getByRole("button", { name: "Insert reference", exact: true }).click()
  const term = introduction.getByRole("button", { name: "SLA", exact: true })
  await term.waitFor()
  await term.click()
  await inspector.getByText(definition, { exact: true }).waitFor()
  await button("Close inspector").click()

  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, node.childNodes.length))
  })
  await button("Insert clause reference").click()
  assert.equal(await dialog.getByRole("checkbox").count(), 0)
  await dialog.getByLabel("Destination clause", { exact: true }).selectOption({ label: "2. Definitions" })
  await dialog.getByRole("button", { name: "Insert reference", exact: true }).click()
  await introduction.getByRole("button", { name: "Clause 2", exact: true }).waitFor()
  await choose("Definitions").click()
  await button("Move selected clause up").click()
  await introduction.getByRole("button", { name: "Clause 1", exact: true }).waitFor()
  await saved()
  await page.reload()
  await term.waitFor()
  await introduction.getByRole("button", { name: "Clause 1", exact: true }).waitFor()

  const definitionId = await section("Definitions").getAttribute("data-clause")
  const bookmark = `cc_${definitionId.slice(7).replaceAll("-", "")}`
  const download = page.waitForEvent("download")
  await button("Download DOCX draft").click()
  const document = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  const linked = [...document.matchAll(/<w:hyperlink\b[^>]*>.*?<\/w:hyperlink>/gs)].map(([xml]) => xml)
  assert.equal(linked.length, 2)
  for (const [index, label] of ["SLA", "Clause 1"].entries()) {
    assert(linked[index].includes(`w:anchor="${bookmark}"`) && linked[index].includes(`>${label}</w:t>`))
  }

  await choose("Definitions").click()
  await button("Remove selected clause").click()
  const broken = introduction.getByRole("button", { name: "Unresolved reference", exact: true })
  await broken.nth(1).waitFor()
  assert.equal(await broken.count(), 2)
} finally {
  await browser.close()
}
