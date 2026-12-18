// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createClauseNote, listContractNotes } from "../../../src/server/contract-notes.ts"
import { createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listReplyNotifications } from "../../../src/server/reply-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const ownerId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const modes = page => page.getByRole("group", { name: "Document view", exact: true })
const saved = page => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
const section = page => page.getByTestId("canvas").locator("[data-clause=payment]")
const originalText = "Pay £30 within 14 days."
const editedText = "Pay £60 within 14 days."

function savedWording(page, expected) {
  return page.waitForFunction(value => {
    const paragraph = document.querySelector("[data-clause=payment] .clause-body p")?.cloneNode(true)
    paragraph?.querySelectorAll(".draft-caret").forEach(marker => marker.remove())
    return paragraph?.textContent === value
  }, expected)
}

try {
  const [owner, editor, reviewer] = await Promise.all(Array.from({ length: 3 }, () =>
    browser.newPage({ viewport: { width: 1440, height: 900 } })))
  for (const page of [owner, editor, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: ownerId,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Discussion continuity fixture"))
  assert(await createContract(pool, scope, "Synthetic discussion continuity agreement"))
  const draft = readDraft(null)
  draft.clauses.payment.content = [{ type: "paragraph", content: [{ type: "text", text: originalText }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const note = { id: randomUUID(), revision: 2, clause: "payment", reason: "client", body: "Confirm the amount with the client." }
  assert(await createClauseNote(pool, scope, note))

  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const editorInfo = { name: "Continuity Editor", email: "continuity-editor@example.test", role: "editor", password }
  const reviewerInfo = { name: "Continuity Reviewer", email: "continuity-reviewer@example.test", role: "reviewer", password }
  await registerColleague(owner, editor, editorInfo)
  await registerColleague(owner, reviewer, reviewerInfo)
  await Promise.all([enrolFirstSession(editor, { origin, ...editorInfo }), enrolFirstSession(reviewer, { origin, ...reviewerInfo })])
  const people = await listProjectAccess(pool, scope)
  const editorId = people.find(person => person.email === editorInfo.email).id
  const recipient = people.find(person => person.email === reviewerInfo.email).id
  const recipientScope = { ...scope, actorId: recipient }
  const contract = project + "/contracts/" + scope.contractId
  await Promise.all([owner, editor].map(page => page.goto(contract + "?clause=payment")))
  await savedWording(editor, originalText)
  await editor.context().setOffline(true)
  await section(editor).locator("p").evaluate(node => {
    const editor = node.closest(".tiptap").editor
    const from = editor.view.posAtDOM(node, 0)
    const to = editor.view.posAtDOM(node, node.childNodes.length)
    editor.view.focus()
    editor.commands.setTextSelection({ from, to })
  })
  await editor.keyboard.insertText(editedText)
  await savedWording(editor, editedText)
  await editor.getByRole("status").getByText("Could not save", { exact: true }).waitFor()

  await button(modes(owner), "Structure").click()
  await button(owner, "Move Fees and payment down").click()
  await saved(owner)
  const moved = await readContract(pool, scope)
  assert.equal(moved.revision, 3)
  assert.equal(moved.draft.order.indexOf("payment"), draft.order.indexOf("payment") + 1)
  await button(modes(owner), "Write").click()
  await editor.context().setOffline(false)
  await Promise.all([owner, editor].map(page => savedWording(page, editedText)))
  await saved(editor)
  const reconnected = await readContract(pool, scope)
  assert.equal(reconnected.revision, 4)
  assert.deepEqual(reconnected.draft.order, moved.draft.order)
  assert.deepEqual((await listContractNotes(pool, scope)).map(item => [item.id, item.clause, item.revision]),
    [[note.id, "payment", 2]])

  const notesUrl = contract + "/notes"
  await owner.goto(notesUrl)
  const discussion = owner.locator("#note-" + note.id)
  await discussion.getByRole("link", { name: "Original revision 2", exact: true }).waitFor()
  await discussion.locator("summary").filter({ hasText: /^Reply$/ }).click()
  await discussion.getByLabel("Mention a colleague").selectOption(recipient)
  await discussion.getByLabel("Reply", { exact: true }).fill("Please confirm the payment wording.")
  await button(discussion, "Post reply").click()
  await discussion.getByText("Mentioned @" + reviewerInfo.name, { exact: true }).waitFor()
  const postedReply = discussion.locator(".discussion-history li").filter({ hasText: "Please confirm the payment wording." })
  await postedReply.locator(".discussion-author").filter({ hasText: "Browser Owner" }).waitFor()
  assert.match(await postedReply.locator("time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T.*Z$/)
  await discussion.locator("summary").filter({ hasText: /^Assign discussion$/ }).click()
  await discussion.getByLabel("Assignee", { exact: true }).selectOption(recipient)
  await button(discussion, "Save assignee").click()
  await discussion.getByText("Assigned to " + reviewerInfo.name, { exact: true }).waitFor()
  await button(discussion, "Useful").click()
  await button(discussion, "Useful · 1").waitFor()
  await button(discussion, "Resolve discussion").click()
  await button(discussion, "Reopen discussion").click()
  await button(discussion, "Resolve discussion").waitFor()
  for (const type of ["mention", "assignment"]) {
    const result = await listReplyNotifications(pool, recipientScope, { type })
    assert.equal(result.unread, 1)
    assert.equal(result.notifications.length, 1)
  }

  await owner.goto(contract + "/versions?undo=3")
  const preview = owner.getByRole("region", { name: "Preview undo of revision 3", exact: true })
  await button(preview, "Apply undo as a new revision").click()
  await owner.waitForURL(contract + "/versions#revision-5")
  const undone = await readContract(pool, scope)
  assert.deepEqual(undone.draft.order, draft.order)
  assert.equal(undone.draft.clauses.payment.content[0].content[0].text, editedText)
  const [undo, collaborator] = (await listContractRevisions(pool, scope)).revisions
  assert.deepEqual([undo.undoesRevision, undo.authorId, collaborator.authorId], [3, ownerId, editorId])
  await owner.goto(notesUrl)
  await discussion.getByRole("link", { name: "Original revision 2", exact: true }).click()
  await section(owner).getByText(originalText, { exact: true }).waitFor()

  await owner.goto(contract + "?revision=5")
  await savedWording(owner, editedText)
  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const xml = execFileSync("unzip", ["-p", await (await download).path(), "word/*.xml", "docProps/*.xml"], { encoding: "utf8" })
  assert(xml.includes(editedText))
  for (const privateValue of [note.id, note.body, "Please confirm the payment wording.", reviewerInfo.name]) {
    assert(!xml.includes(privateValue))
  }

  await reviewer.goto(workspace + "/notifications?type=assignment")
  await reviewer.getByRole("link", { name: "Open discussion", exact: true }).click()
  await reviewer.waitForURL(notesUrl + "#note-" + note.id)
  await reviewer.goto(contract)
  await savedWording(reviewer, editedText)
  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + reviewerInfo.name).click()
  await reviewer.getByRole("heading", { name: "Draft unavailable", exact: true }).waitFor()
  assert.equal((await reviewer.request.get(notesUrl)).status(), 404)
  assert.equal((await listReplyNotifications(pool, recipientScope)).unread, 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
