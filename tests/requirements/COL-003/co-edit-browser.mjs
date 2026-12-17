// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, listContractNotes } from "../../../src/server/contract-notes.ts"
import { listContractRevisions, readContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const paragraph = page => page.getByTestId("canvas").locator(".clause-body p")
const saved = page => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
const retry = page => page.getByRole("status").filter({ hasText: /^Could not save$/ }).waitFor()

function passage(page, expected) {
  return page.waitForFunction(value => {
    const text = document.querySelector(".clause-body p")?.cloneNode(true)
    text?.querySelectorAll(".draft-caret").forEach(marker => marker.remove())
    return text?.textContent === value
  }, expected)
}

async function change(page, text) {
  await page.bringToFront()
  await paragraph(page).evaluate(node => {
    const editor = node.closest(".tiptap").editor
    const from = editor.view.posAtDOM(node, 0)
    const to = editor.view.posAtDOM(node, node.childNodes.length)
    editor.view.focus()
    editor.commands.setTextSelection({ from, to })
  })
  await page.keyboard.insertText(text)
  await passage(page, text)
}

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await ownerContext.newPage()
  const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Co-editing fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Co-editing fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const editorAccount = { email: "editor@example.test", name: "Synthetic Editor", role: "editor", password }
  const readerAccount = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, editor, editorAccount)
  await registerColleague(owner, reader, readerAccount)
  await enrolFirstSession(editor, { origin, ...editorAccount })
  await enrolFirstSession(reader, { origin, ...readerAccount })

  await owner.goto(project)
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic shared agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const initial = await readContract(pool, scope)
  const [clause] = initial.draft.order
  const note = { id: randomUUID(), revision: 1, clause, reason: "client", body: "Check the price with the client." }
  assert(await createClauseNote(pool, scope, note))
  const fixed = await owner.context().newPage()
  await fixed.goto(contract + "?revision=1")
  await Promise.all([editor.goto(contract), reader.goto(contract)])
  const readerDocument = reader.getByTestId("canvas").locator(".tiptap")
  await readerDocument.waitFor()
  assert.equal(await readerDocument.getAttribute("contenteditable"), "false")

  await change(owner, "Pay £30. Send notice in ten days.")
  await saved(owner)
  await Promise.all([passage(editor, "Pay £30. Send notice in ten days."), passage(reader, "Pay £30. Send notice in ten days.")])
  await passage(fixed, "")

  await editor.context().setOffline(true)
  await change(editor, "Pay £60. Send notice in ten days.")
  await retry(editor)
  await change(owner, "Pay £30. Send notice in five days.")
  await saved(owner)
  await passage(reader, "Pay £30. Send notice in five days.")
  await editor.context().setOffline(false)
  const merged = "Pay £60. Send notice in five days."
  await Promise.all([owner, editor, reader].map(page => passage(page, merged)))
  await saved(editor)
  assert.deepEqual((await listContractRevisions(pool, scope)).revisions.map(item => item.revision), [4, 3, 2, 1])

  await editor.context().setOffline(true)
  const mine = "Pay £100. Send notice in five days."
  const theirs = "Pay £85. Send notice in five days."
  await change(editor, mine)
  await retry(editor)
  await change(owner, theirs)
  await saved(owner)
  await passage(reader, theirs)
  await editor.context().setOffline(false)
  await editor.getByRole("alert").filter({ hasText: /^A newer revision exists/ }).waitFor()
  await button(editor, "Compare changes").click()
  const dialog = editor.getByRole("dialog", { name: "Compare draft changes" })
  await dialog.getByText(mine, { exact: true }).waitFor()
  await dialog.getByText(theirs, { exact: true }).waitFor()
  assert.equal(await button(dialog, "Apply resolution").isEnabled(), false)
  await dialog.getByRole("radio", { name: "My version", exact: true }).check()
  await button(dialog, "Apply resolution").click()
  await Promise.all([owner, editor, reader].map(page => passage(page, mine)))
  await saved(editor)
  assert.deepEqual((await listContractRevisions(pool, scope)).revisions.map(item => item.revision), [6, 5, 4, 3, 2, 1])
  const [anchored] = await listContractNotes(pool, scope)
  assert.deepEqual([anchored.id, anchored.clause, anchored.revision], [note.id, clause, 1])
  assert.deepEqual((await readContract(pool, scope)).draft.order, [clause])
  await passage(fixed, "")

  const access = await owner.context().newPage()
  await access.goto(project + "/people")
  await button(access, "Remove access for Synthetic Reader").click()
  await reader.getByRole("heading", { name: "Draft unavailable", exact: true }).waitFor()
  assert.equal((await reader.request.get(contract)).status(), 404)
  const final = "Pay £111. Send notice in five days."
  await change(owner, final)
  await saved(owner)
  await passage(editor, final)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
