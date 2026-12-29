// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { saveContract } from "../../../src/server/contracts.ts"
import { chooseInsertCommands, insertMenu } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  const reader = await browser.newPage()
  for (const browserPage of [page, reader]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Insertion commands project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Insertion commands project" }).waitFor()
  const project = page.url()
  await page.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await page.goto(project)
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic insertion agreement")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const draft = readDraft(null)
  // Keep the sheet scrollable after the selected clause even when the host uses compact font metrics.
  const finalClause = draft.clauses[draft.order.at(-1)]
  finalClause.content.push(...Array.from({ length: 24 }, (_, index) => ({
    type: "paragraph", content: [{ type: "text", text: `Synthetic closing paragraph ${index + 1}.` }],
  })))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  await page.goto(contract + "?clause=services")
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const paragraph = editor.locator('[data-clause="services"] .clause-body p').first()
  const menu = page.getByRole("dialog", { name: "Insert at cursor" })
  const search = menu.getByRole("textbox", { name: "Search insertion commands" })
  const readDocument = () => editor.evaluate(element => element.editor.state.doc.toJSON())

  await paragraph.click()
  await page.keyboard.press("Home")
  await page.keyboard.insertText("Opening wording ")
  const position = await editor.evaluate(element => element.editor.state.selection.from)
  const before = await readDocument()
  await page.keyboard.press("/")
  await search.waitFor()
  assert.deepEqual(await readDocument(), before)
  const caret = await editor.evaluate(element => element.editor.view.coordsAtPos(element.editor.state.selection.from))
  const bounds = await menu.boundingBox()
  assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1440 && bounds.y + bounds.height <= 900)
  assert(Math.abs(bounds.y - caret.bottom) < 190 || Math.abs(bounds.y + bounds.height - caret.top) < 190)
  const scrolled = await page.getByTestId("canvas").evaluate(canvas => {
    const before = canvas.scrollTop
    const remaining = canvas.scrollHeight - canvas.clientHeight - before
    canvas.scrollTop += remaining >= 96 ? 96 : -96
    return Math.abs(canvas.scrollTop - before)
  })
  assert(scrolled >= 48, "the open menu's caret moves with the sheet")
  const menuFollowsCaret = ({ from, priorLeft }) => {
    const editor = document.querySelector(".tiptap")?.editor
    const menu = document.querySelector(".insert-commands[open]")?.getBoundingClientRect()
    if (!editor || !menu) return false
    const caret = editor.view.coordsAtPos(from)
    const expectedLeft = Math.min(Math.max(caret.left, 8), window.innerWidth - menu.width - 8)
    return (priorLeft === undefined || Math.abs(priorLeft - caret.left) >= 32) &&
      Math.abs(menu.left - expectedLeft) < 4 &&
      Math.min(Math.abs(menu.top - caret.bottom - 6), Math.abs(caret.top - menu.bottom - 6)) < 4
  }
  await page.waitForFunction(menuFollowsCaret, { from: position })
  await page.setViewportSize({ width: 1150, height: 790 })
  await page.waitForFunction(menuFollowsCaret, { from: position, priorLeft: caret.left })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForFunction(menuFollowsCaret, { from: position })
  await search.fill("ref")
  assert.equal(await menu.getByRole("button", { name: /footnote/ }).count(), 0)
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  const linkForm = page.getByRole("dialog", { name: "Insert clause reference" })
  await linkForm.getByLabel("Destination clause").selectOption("definitions")
  await button(linkForm, "Insert reference").click()
  const inserted = await editor.evaluate((element, from) => element.editor.state.doc.nodeAt(from)?.attrs.target, position)
  assert.equal(inserted, "definitions")
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), before)

  await editor.evaluate((element, from) => {
    element.editor.commands.setTextSelection(from)
    element.editor.view.focus()
  }, position)
  await page.keyboard.press("/")
  await search.fill("foot")
  await page.keyboard.press("Enter")
  const footnoteForm = page.getByRole("dialog", { name: "Add footnote" })
  await button(footnoteForm, "Close footnote form").click()
  await footnoteForm.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), before)

  await editor.evaluate(element => element.editor.view.focus())
  await page.keyboard.press("/")
  await search.fill("literal")
  await page.keyboard.press("Escape")
  await paragraph.filter({ hasText: "Opening wording /literal" }).waitFor()
  await page.keyboard.type(" 2026/12/17 7/8 https://example.test")
  await paragraph.filter({ hasText: "2026/12/17 7/8 https://example.test" }).waitFor()
  assert.equal(await menu.count(), 0)

  await page.setViewportSize({ width: 800, height: 810 })
  await paragraph.scrollIntoViewIfNeeded()
  const tabletPosition = position - "Opening wording ".length + 4
  await editor.evaluate((element, from) => {
    element.editor.commands.setTextSelection(from)
    element.editor.view.focus()
  }, tabletPosition)
  await page.waitForFunction(from => document.querySelector(".tiptap")?.editor.state.selection.from === from, tabletPosition)
  await chooseInsertCommands(page, "touch")
  const tabletMenu = await menu.boundingBox()
  assert(tabletMenu.y >= 0 && tabletMenu.y + tabletMenu.height <= 810, "the full command list stays in the viewport")
  assert.equal(await menu.getByRole("button", { name: /^\/(formula|ai) / }).count(), 0)
  await menu.getByRole("button", { name: /\/footnote/ }).tap()
  await footnoteForm.getByLabel("Footnote text").fill("Retain the evidence.")
  await button(footnoteForm, "Insert footnote").tap()
  await footnoteForm.waitFor({ state: "hidden" })
  const notePosition = await editor.evaluate(element => {
    let found
    element.editor.state.doc.descendants((node, at) => {
      if (node.type.name === "footnote" && node.attrs.text === "Retain the evidence.") found = at
    })
    return found
  })
  assert.equal(notePosition, tabletPosition)
  const insertSignature = async () => {
    await paragraph.evaluate(node => {
      const editor = node.closest(".tiptap").editor
      editor.commands.setTextSelection(editor.view.posAtDOM(node, 0))
      editor.view.focus()
    })
    await page.keyboard.press("/")
    await search.fill("signature")
    await search.press("Enter")
  }
  await insertSignature()
  const signature = editor.locator('section[data-clause="services"]').getByRole("table")
  await signature.getByRole("cell", { name: "Signature", exact: true }).waitFor()
  await button(page, "Undo").click()
  assert.equal(await signature.count(), 0)
  await insertSignature()
  await signature.getByRole("cell", { name: "For and on behalf of", exact: true }).waitFor()
  await page.keyboard.insertText("Example Signing Company")
  await signature.getByRole("cell", { name: "Example Signing Company", exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const download = page.waitForEvent("download")
  await button(page, "Download DOCX draft").click()
  const xml = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  for (const text of ["For and on behalf of", "Example Signing Company", "Signature", "Date"]) assert(xml.includes(text))

  const beforeContextChecks = await readDocument()
  await signature.getByRole("cell", { name: "Example Signing Company", exact: true }).click()
  await chooseInsertCommands(page)
  await search.fill("page-break")
  await menu.getByRole("status").getByText("No matching insertion commands.", { exact: true }).waitFor()
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), beforeContextChecks)

  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, 0))
    editor.view.focus()
  })
  await button(page, "Bulleted list").click()
  await editor.getByRole("list").waitFor()
  const listDraft = await readDocument()
  await chooseInsertCommands(page)
  await search.fill("page-break")
  await menu.getByRole("status").getByText("No matching insertion commands.", { exact: true }).waitFor()
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), listDraft)
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), beforeContextChecks)

  const beforeDefinition = await readDocument()
  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, 0))
    editor.view.focus()
  })
  await page.keyboard.press("/")
  await search.fill("definition")
  await search.press("Enter")
  const definition = page.getByRole("dialog", { name: "Create a definition", exact: true })
  await definition.getByLabel("Term or abbreviation", { exact: true }).fill("SLA")
  await definition.getByLabel("Meaning", { exact: true }).fill("Service level agreement for the agreed deliverables.")
  await button(definition, "Insert definition and link").click()
  const linked = paragraph.locator("[data-reference]").filter({ hasText: "SLA" })
  await linked.waitFor()
  const afterDefinition = await readDocument()
  const next = afterDefinition.content[afterDefinition.content.findIndex(node => node.attrs.id === "services") + 1]
  assert.equal(next.attrs.title, "SLA")
  assert.equal(next.content[0].content[0].text, "Service level agreement for the agreed deliverables.")
  const reference = afterDefinition.content.find(node => node.attrs.id === "services").content[0].content
    .find(node => node.type === "reference" && node.attrs.wording === "SLA")
  assert.equal(reference.attrs.target, next.attrs.id)
  assert.equal(reference.attrs.relationship, "definition")
  const otherParagraph = editor.locator('[data-clause="acceptance"] .clause-body p').first()
  const otherCaret = await otherParagraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    const position = editor.view.posAtDOM(node, 0)
    editor.commands.setTextSelection(position)
    editor.view.focus()
    return position
  })
  await page.keyboard.press("/")
  await search.fill("reference")
  await search.press("Enter")
  await linkForm.getByLabel("Destination clause").selectOption(next.attrs.id)
  await linkForm.getByLabel("Link type").selectOption("definition")
  await button(linkForm, "Insert reference").click()
  const secondReference = await editor.evaluate((element, from) => element.editor.state.doc.nodeAt(from)?.attrs, otherCaret)
  assert.equal(secondReference.target, next.attrs.id)
  assert.equal(secondReference.relationship, "definition")
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), afterDefinition)
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), beforeDefinition)

  await page.setViewportSize({ width: 1440, height: 900 })
  const outline = page.getByRole("navigation", { name: "Document outline" })
  const clauseTitle = outline.getByLabel("Clause title", { exact: true })
  await button(page, "Toggle outline").click()
  await outline.waitFor({ state: "hidden" })
  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, 0))
    editor.view.focus()
  })
  const desktopCaret = await editor.evaluate(element => element.editor.state.selection.from)
  const openDesktopClause = async () => {
    await page.keyboard.press("/")
    await search.fill("clause")
    await search.press("Enter")
    await clauseTitle.waitFor()
    await page.waitForFunction(() => document.activeElement?.id === "clause-title")
  }
  await openDesktopClause()
  await clauseTitle.fill("Cancelled desktop clause")
  await page.keyboard.press("Escape")
  await outline.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), beforeDefinition)
  assert.equal(await editor.evaluate(element => element.editor.state.selection.from), desktopCaret)

  await openDesktopClause()
  await clauseTitle.fill("Desktop scope clarification")
  await button(outline, "Add").click()
  await outline.waitFor({ state: "hidden" })
  await editor.getByRole("heading", { name: /Desktop scope clarification$/ }).waitFor()
  assert.equal(await editor.evaluate(element => element.editor.state.selection.$from.node(1).attrs.title), "Desktop scope clarification")
  const headingCaret = await button(page, "Undo").evaluate(async control => {
    const editor = document.querySelector(".tiptap").editor
    control.focus()
    control.click()
    const cursor = editor.state.selection.from
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
    const headingCommand = [...document.querySelectorAll("button[data-command-result]")]
      .find(command => command.textContent.includes("/heading"))
    headingCommand.click()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    if (document.activeElement?.id !== "clause-title") throw Error("Undo reclaimed focus after the heading form opened")
    return cursor
  })
  assert.deepEqual(await readDocument(), beforeDefinition)
  const originalHeading = beforeDefinition.content.find(node => node.attrs.id === "services")
  const openHeading = async () => {
    await page.keyboard.press("/")
    await search.fill("heading")
    await menu.getByRole("button", { name: "/heading Rename this clause", exact: true }).waitFor()
    await search.press("Enter")
    await clauseTitle.waitFor()
    await page.waitForFunction(() => document.activeElement?.id === "clause-title")
    assert.equal(await clauseTitle.inputValue(), originalHeading.attrs.title)
  }
  await clauseTitle.fill("Cancelled service heading")
  assert.equal(await clauseTitle.inputValue(), "Cancelled service heading")
  assert.deepEqual(await readDocument(), beforeDefinition)
  await page.keyboard.press("Escape")
  await outline.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), beforeDefinition)
  assert.equal(await editor.evaluate(element => element.editor.state.selection.from), headingCaret)

  await openHeading()
  await clauseTitle.fill("Service scope and boundaries")
  await button(outline, "Save title").click()
  await outline.waitFor({ state: "hidden" })
  await editor.getByRole("heading", { name: /Service scope and boundaries$/ }).waitFor()
  const changedHeading = (await readDocument()).content.find(node => node.attrs.id === "services")
  assert.equal(changedHeading.attrs.title, "Service scope and boundaries")
  assert.deepEqual(changedHeading.content, originalHeading.content)
  assert.equal(await editor.evaluate(element => element.editor.state.selection.from), headingCaret)
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), beforeDefinition)

  await page.setViewportSize({ width: 640, height: 810 })
  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, 0) + 2)
    editor.view.focus()
  })
  const originalCaret = await editor.evaluate(element => element.editor.state.selection.from)
  const openClauseForm = async () => {
    await chooseInsertCommands(page, "touch")
    await menu.getByRole("button", { name: "/clause Add a clause after this one", exact: true }).tap()
    await clauseTitle.waitFor()
    await page.waitForFunction(() => document.activeElement?.id === "clause-title")
  }
  await outline.waitFor({ state: "hidden" })
  await openClauseForm()
  await clauseTitle.fill("Cancelled title")
  await page.keyboard.press("Escape")
  await outline.waitFor({ state: "hidden" })
  assert.deepEqual(await readDocument(), beforeDefinition)
  assert.equal(await editor.evaluate(element => element.editor.state.selection.from), originalCaret)

  await editor.evaluate(element => element.editor.view.focus())
  await paragraph.evaluate(node => {
    const editor = node.closest(".tiptap").editor
    editor.commands.setTextSelection(editor.view.posAtDOM(node, 0))
  })
  await page.keyboard.press("/")
  await search.fill("clause")
  await search.press("Enter")
  await clauseTitle.fill("Additional services")
  await button(outline, "Add").tap()
  await outline.waitFor({ state: "hidden" })
  const afterClause = await readDocument()
  const sourceIndex = afterClause.content.findIndex(node => node.attrs.id === "services")
  const addedClause = afterClause.content[sourceIndex + 1]
  assert.equal(addedClause.attrs.title, "Additional services")
  assert.deepEqual(addedClause.content, [{ type: "paragraph" }])
  assert.equal(await editor.evaluate(element => element.editor.state.selection.$from.node(1).attrs.id), addedClause.attrs.id)
  await button(page, "Undo").click()
  assert.deepEqual(await readDocument(), beforeDefinition)

  await chooseDocumentView(page, "Read")
  assert.equal(await insertMenu(page).count(), 0)
  await reader.goto(contract)
  await reader.getByRole("heading", { name: "Synthetic insertion agreement", level: 1 }).waitFor()
  assert.equal(await insertMenu(reader).count(), 0)
  assert.equal(await reader.getByTestId("canvas").locator(".tiptap").getAttribute("contenteditable"), "false")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
