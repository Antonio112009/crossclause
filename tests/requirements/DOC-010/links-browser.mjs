// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"
import { chooseInsert } from "../../browser/contract-page.mjs"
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
  const noteDialog = page.getByRole("dialog", { name: "Add footnote", exact: true })
  const section = name => canvas.locator(".clause").filter({ has: page.getByRole("heading", { name: new RegExp(`${name}$`) }) })
  const introduction = section("Introduction")
  const paragraph = introduction.locator(".clause-body p")
  const addFootnote = async text => {
    await chooseInsert(page, "Footnote")
    await noteDialog.getByLabel("Footnote text", { exact: true }).fill(text)
    await noteDialog.getByRole("button", { name: "Insert footnote", exact: true }).click()
  }

  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Reference authoring project")
  await button("Create project").click()
  await page.getByRole("heading", { name: "Reference authoring project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic SLA agreement")
  await button("Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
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
  await page.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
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

  const incidentNote = "An incident starts when the service desk records its ticket."
  const definitionNote = "The parties keep the current service levels with the agreement."
  await paragraph.evaluate(node => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const start = text.textContent.indexOf("incident")
      if (start < 0) continue
      const editor = node.closest(".tiptap").editor
      const from = editor.view.posAtDOM(text, start)
      editor.commands.setTextSelection({ from, to: from + "incident".length })
      return
    }
    throw Error("Missing footnoted word")
  })
  await addFootnote(incidentNote)
  const marker = introduction.getByRole("button", { name: "Footnote 1", exact: true })
  await page.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
  await marker.press("Enter")
  await inspector.getByText(incidentNote, { exact: true }).waitFor()
  await button("Close inspector").click()
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Footnote 1")

  await choose("Definitions").click()
  await section("Definitions").locator(".clause-body p").evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, node.childNodes.length))
  })
  await addFootnote(definitionNote)
  await section("Definitions").getByRole("button", { name: "Footnote 2", exact: true }).waitFor()
  await button("Move selected clause up").click()
  await button("Move clause").click()
  await introduction.getByRole("button", { name: "Clause 1", exact: true }).waitFor()
  await introduction.getByRole("button", { name: "Footnote 2", exact: true }).waitFor()
  await section("Definitions").getByRole("button", { name: "Footnote 1", exact: true }).waitFor()
  await saved()
  await page.reload()
  await term.waitFor()
  await introduction.getByRole("button", { name: "Clause 1", exact: true }).waitFor()
  await introduction.getByRole("button", { name: "Footnote 2", exact: true }).waitFor()

  await page.goto(contract + "/notes")
  const internal = "Private advice about the scope of the service levels."
  await page.getByLabel("Internal note", { exact: true }).fill(internal)
  await button("Add note").click()
  await page.getByText(internal, { exact: true }).waitFor()
  await page.goto(contract)
  await page.emulateMedia({ media: "print" })
  const printed = page.getByRole("region", { name: "Footnotes", exact: true })
  await printed.getByText(incidentNote, { exact: true }).waitFor()
  assert.deepEqual(await printed.getByRole("listitem").allTextContents(), [definitionNote, incidentNote])
  await page.emulateMedia({ media: "screen" })

  const definitionId = await section("Definitions").getAttribute("data-clause")
  const bookmark = `cc_${definitionId.slice(7).replaceAll("-", "")}`
  const download = page.waitForEvent("download")
  await button("Download DOCX draft").click()
  const file = await (await download).path()
  const document = execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8" })
  const footnotes = execFileSync("unzip", ["-p", file, "word/footnotes.xml"], { encoding: "utf8" })
  const linked = [...document.matchAll(/<w:hyperlink\b[^>]*>.*?<\/w:hyperlink>/gs)].map(([xml]) => xml)
  assert.equal(linked.length, 2)
  for (const [index, label] of ["SLA", "Clause 1"].entries()) {
    assert(linked[index].includes(`w:anchor="${bookmark}"`) && linked[index].includes(`>${label}</w:t>`))
  }
  assert.deepEqual([...document.matchAll(/<w:footnoteReference w:id="(\d+)"/g)].map(([, id]) => id), ["1", "2"])
  assert(footnotes.includes(definitionNote) && footnotes.includes(incidentNote))
  assert(!document.includes(internal) && !footnotes.includes(internal))

  const search = new URL(contract)
  search.pathname = search.pathname.split("/projects/")[0] + "/search"
  await page.goto(search.href)
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill('"records its ticket"')
  await button("Search").click()
  await page.getByRole("region", { name: "Clauses", exact: true }).getByRole("link", { name: /Introduction/ }).waitFor()

  await page.goto(contract)
  await choose("Definitions").click()
  await button("Remove selected clause").click()
  await page.getByRole("dialog", { name: "Review links before removing a clause", exact: true })
    .getByRole("button", { name: "Remove clause", exact: true }).click()
  const broken = introduction.getByRole("button", { name: "Unresolved reference", exact: true })
  await broken.nth(1).waitFor()
  assert.equal(await broken.count(), 2)
} finally {
  await browser.close()
}
