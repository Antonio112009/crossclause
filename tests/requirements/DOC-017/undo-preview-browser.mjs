// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot, readContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { applyHistoricalUndo } from "../../../src/server/historical-undo.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { approveSnapshot, listSnapshotReviewRequests, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const author = await browser.newPage()
  const colleague = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [author, colleague, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(author, { origin, email: "owner@example.test", password })
  await author.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await author.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  await author.getByLabel("Project name").fill("Historical edits project")
  await button(author, "Create project").click()
  await author.getByRole("heading", { name: "Historical edits project", exact: true }).waitFor()
  const project = author.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  await author.goto(project + "/people")
  const invitedEditor = { email: "editor@example.test", name: "Second author", role: "editor", password }
  await registerColleague(author, colleague, invitedEditor)
  await enrolFirstSession(colleague, { origin, ...invitedEditor })
  const invitedReader = { email: "reader@example.test", name: "Fixture reader", role: "reader", password }
  await registerColleague(author, reader, invitedReader)
  await enrolFirstSession(reader, { origin, ...invitedReader })

  const scope = { organisationId, projectId, contractId: randomUUID(), actorId }
  const access = await listProjectAccess(pool, scope)
  const editor = { ...scope, actorId: access.find(grant => grant.email === invitedEditor.email)?.id }
  assert(editor.actorId)
  assert(await createContract(pool, scope, "Synthetic deadline agreement", undefined, { code: "EW", customName: null }))
  const url = project + "/contracts/" + scope.contractId + "/versions"
  const initial = await readContract(pool, scope)
  const [clause] = initial.draft.order
  const draft = structuredClone(initial.draft)
  const originalDeadline = "Give notice within 14 days."
  const changedDeadline = "Give notice within 30 days."
  const laterDeadline = "Give notice within 45 days."
  const laterSentence = "Copy the new accounts contact."
  const priorSentence = "Copy accounts."
  draft.clauses[clause].content = [paragraph(originalDeadline + " " + priorSentence)]
  const save = async (version, scope) => {
    const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: version - 1, draft })
    assert.equal(saved.status, "saved")
    assert.equal(saved.revision, version)
  }
  await save(2, scope)
  draft.clauses[clause].content[0] = paragraph(changedDeadline + " " + priorSentence)
  await save(3, scope)
  const approved = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Agreed fictional wording" })
  assert(approved)
  assert(await submitSnapshotForReview(pool, editor, approved.id))
  assert.equal(await approveSnapshot(pool, scope, approved.id, "Approved for the synthetic test."), "saved")
  const approvedDecision = (await listSnapshotReviewRequests(pool, scope)).get(3)
  const approvedDraft = (await readContract(pool, scope, 3)).draft
  draft.clauses[clause].content[0] = paragraph(changedDeadline + " " + laterSentence)
  await save(4, editor)

  await author.goto(url)
  await author.getByRole("link", { name: "Preview undo of revision 3", exact: true }).click()
  const preview = revision => author.getByRole("region", { name: "Preview undo of revision " + revision, exact: true })
  await preview(3).getByText(originalDeadline + " " + laterSentence, { exact: true }).waitFor()
  await preview(3).getByText(changedDeadline + " " + laterSentence, { exact: true }).waitFor()
  await preview(3).getByText("No structural findings would change.", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 4)
  assert.equal((await reader.request.get(url + "?undo=3")).status(), 404)
  assert.equal((await author.request.get(url + "?undo=99")).status(), 404)

  const lateAddition = "Keep the signed notice receipt."
  draft.clauses[clause].content.push(paragraph(lateAddition))
  await save(5, editor)
  const apply = page => button(page, "Apply undo as a new revision")
  await apply(preview(3)).click()
  await preview(3).getByRole("alert").getByText(/The draft advanced/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 5)

  await author.reload()
  await preview(3).getByText(originalDeadline + " " + laterSentence + " " + lateAddition, { exact: true }).waitFor()
  await apply(preview(3)).click()
  await author.waitForURL(url + "#revision-6")
  await author.locator("#revision-6").getByRole("link", { name: "Reverses revision 3", exact: true }).waitFor()
  const restored = await readContract(pool, scope)
  assert.equal(restored.revision, 6)
  assert.deepEqual(restored.draft.clauses[clause].content, [originalDeadline + " " + laterSentence, lateAddition].map(paragraph))
  assert.deepEqual(await readContractSnapshot(pool, scope, approved.id), approved)
  assert.deepEqual((await listSnapshotReviewRequests(pool, scope)).get(3), approvedDecision)
  assert.deepEqual((await readContract(pool, scope, approved.revision)).draft, approvedDraft)
  const [undo, collaborator, , original] = (await listContractRevisions(pool, scope)).revisions
  assert.equal(undo.authorId, scope.actorId)
  assert.equal(undo.undoesRevision, 3)
  assert.equal(collaborator.authorId, editor.actorId)
  assert.equal(original.revision, 3)
  assert.equal(original.authorId, scope.actorId)

  const replay = { revision: 6, base: 6, requestId: randomUUID() }
  const reversion = await applyHistoricalUndo(pool, editor, replay)
  assert.equal(reversion.status, "saved")
  assert.equal(reversion.revision, 7)
  assert.deepEqual(await applyHistoricalUndo(pool, editor, replay), reversion)
  assert.equal((await readContract(pool, scope)).revision, 7)

  draft.clauses[clause].content[0] = paragraph(laterDeadline + " " + laterSentence)
  await save(8, editor)
  await author.goto(url + "?undo=3")
  await preview(3).getByText("Review the conflicting changes manually.", { exact: true }).waitFor()
  assert.equal(await apply(preview(3)).count(), 0)
  for (const wording of [originalDeadline, changedDeadline, laterDeadline]) {
    const comparisons = preview(3).locator(".snapshot-text p").filter({ hasText: wording })
    assert.equal(await comparisons.count(), 1)
  }

  const schedule = "clause-" + randomUUID()
  draft.order.push(schedule)
  draft.clauses[schedule] = { type: "doc", attrs: { title: "Evidence schedule" }, content: [paragraph("Keep the delivery report.")] }
  await save(9, scope)
  draft.clauses[clause].content[1].content.push({ type: "reference", attrs: { target: schedule } })
  await save(10, editor)
  await author.goto(url + "?undo=9")
  await preview(9).getByText("Review the references that would lose their targets.", { exact: true }).waitFor()
  await preview(9).getByText(/→ Evidence schedule/).waitFor()
  assert.equal(await apply(preview(9)).count(), 0)
  assert.equal((await applyHistoricalUndo(pool, scope, { revision: 9, base: 10, requestId: randomUUID() })).status, "blocked")
  assert.equal((await readContract(pool, scope)).revision, 10)
  const earlier = await readContract(pool, scope, 3)
  assert.equal(earlier.draft.clauses[clause].content[0].content[0].text, changedDeadline + " " + priorSentence)

  const response = `clause-${randomUUID()}`
  draft.order.push(response)
  draft.clauses[response] = { type: "doc", attrs: { title: "Response time" }, content: [{ type: "paragraph" }] }
  await save(11, scope)
  draft.clauses[response].content = [paragraph("Respond within two working days.")]
  await save(12, scope)
  await author.goto(url + "?undo=12")
  await preview(12).getByText(/New finding · Empty clause · .*Response time/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 12)

  draft.clauses[response].content = [{ type: "paragraph" }]
  await save(13, editor)
  await author.goto(url + "?undo=13")
  await preview(13).getByText(/Cleared finding · Empty clause · .*Response time/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 13)
  await apply(preview(13)).click()
  await author.waitForURL(url + "#revision-14")
  assert.equal((await readContract(pool, scope)).draft.clauses[response].content[0].content[0].text,
    "Respond within two working days.")

  const variableId = randomUUID()
  const setAmount = value => {
    draft.clauses[response].content[0].content = [{ type: "textVariable", attrs: { id: variableId, name: "Response fee", value } }]
  }
  setAmount("£150")
  await save(15, scope)
  setAmount("£175")
  await save(16, scope)
  setAmount("£200")
  await save(17, editor)
  await author.goto(url + "?undo=16")
  const conflictingAmount = preview(16).locator("details").filter({ hasText: "Variable · Response fee" })
  for (const [label, value] of [["Before revision 16", "£150"], ["Revision 16", "£175"], ["Current revision 17", "£200"]]) {
    await conflictingAmount.getByRole("heading", { name: label, exact: true }).locator("..").getByText(value, { exact: true }).waitFor()
  }
  assert.equal(await apply(preview(16)).count(), 0)
  assert.equal((await applyHistoricalUndo(pool, scope, { revision: 16, base: 17, requestId: randomUUID() })).status, "blocked")
  assert.equal((await readContract(pool, scope)).revision, 17)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
