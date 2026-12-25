// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import {
  listDraftingDecisions, listUnsettledAnswers, readCurrentDraftingAnswer, recordDraftingDecision,
} from "../../../src/server/drafting-decisions.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { sameClauseWording } from "../../../src/lib/draft-merge.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const question = "scope-exclusions"
const answer = "Training is outside the agreed scope."
const existing = "The supplier delivers the listed services."
const reason = "The parties agreed to leave training out."
const longAnswer = "A detailed internal scope decision. ".repeat(65).trim()

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic answer project"))
  assert(await createContract(pool, scope, "Synthetic answer agreement", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const { draft } = await readContract(pool, scope)
  const clause = draft.order.find(id => draft.clauses[id].attrs.title === "Scope and deliverables")
  const otherClause = draft.order.find(id => id !== clause)
  assert(clause && otherClause)
  draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text: existing }] }]
  const save = async (base, next) => assert.equal(
    (await saveContract(pool, scope, { requestId: randomUUID(), base, draft: next })).revision, base + 1)
  await save(1, draft)
  const absentAnswers = async actor => {
    const { draft } = await readContract(pool, actor)
    return Object.entries(await listUnsettledAnswers(pool, actor))
      .filter(([, recorded]) => sameClauseWording(recorded, draft.clauses[clause])).map(([id]) => id)
  }

  // The mark follows the clause's wording through an insertion and its undo.
  await owner.goto(contract + "?clause=" + clause)
  const questions = owner.locator(".drafting-questions")
  const target = owner.getByTestId("canvas").locator(`[data-clause="${clause}"]`)
  const count = questions.getByText("1 answer is not in the draft yet", { exact: true })
  const card = questions.locator(".drafting-question").filter({ hasText: "What is outside scope?" })
  const mark = card.getByText("The clause has not changed since this answer was recorded.", { exact: false })
  await openPanelTab(owner, "Questions")
  await questions.getByLabel("Guidance level", { exact: true }).selectOption("Thorough")
  await card.getByText("Record a decision", { exact: true }).click()
  await card.getByLabel("Answer or reason", { exact: true }).fill(answer)
  await button(card, "Save answer").click()
  await count.waitFor()
  const [first] = await listDraftingDecisions(pool, scope)
  await questions.getByText("Saved decisions (1)", { exact: true }).click()
  await mark.waitFor()
  await card.locator("p.clause-note-body").getByText(answer, { exact: true }).waitFor()
  await button(card, "Preview wording").click()
  await button(owner.getByRole("dialog", { name: "Preview wording", exact: true }), "Insert wording").click()
  await count.waitFor({ state: "detached" })
  assert.equal(await mark.count(), 0)
  await questions.locator("p.clause-note-body").getByText(answer, { exact: true }).waitFor()
  // Deciding another question reloads the guidance after the insertion was saved. Undo must still restore the mark.
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  const next = questions.locator(":scope > .drafting-question")
  await next.getByText("Record a decision", { exact: true }).click()
  await button(next, "Defer").click()
  await questions.getByText("Saved decisions (2)", { exact: true }).waitFor()
  assert.equal(await mark.count(), 0)
  await button(owner, "Undo").click()
  await count.waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()

  // Settle the text, then work from a page loaded on the saved revision.
  const base = (await readContract(pool, scope)).revision
  await owner.reload()
  await openPanelTab(owner, "Questions")
  await questions.getByText("Saved decisions (2)", { exact: true }).click()
  const propose = button(card, "Propose a wording change")
  await propose.click()
  await card.getByText(/^Select the words to change in Scope and deliverables/).waitFor()
  await target.evaluate((node, words) => {
    const { editor } = node.closest(".tiptap")
    let from
    editor.state.doc.descendants((child, position) => {
      if (from === undefined && child.isText && child.text.includes(words)) from = position + child.text.indexOf(words)
    })
    editor.commands.setTextSelection({ from, to: from + words.length })
  }, "listed services")
  const opening = owner.waitForEvent("popup")
  await propose.click()
  const form = await opening
  form.setDefaultTimeout(7500)
  const reasonField = form.getByLabel("Reason", { exact: true })
  await reasonField.waitFor()
  const formUrl = new URL(form.url())
  assert.equal(formUrl.searchParams.get("answer"), first.id)
  assert.equal(formUrl.searchParams.get("revision"), String(base))
  assert(!decodeURIComponent(formUrl.href).includes("Training"))
  assert.equal(await form.locator("form mark").textContent(), "listed services")
  assert.equal(await reasonField.inputValue(), answer)
  await form.getByText(/including project reviewers, will see the reason you save/).waitFor()
  await form.getByLabel("Replacement wording", { exact: true }).fill("listed services without training")
  await reasonField.fill(reason)
  await form.getByLabel("Expected effect", { exact: true }).fill("Makes the limit of the scope clear.")

  // A replaced answer cannot be used by a form that is already open.
  const second = { id: randomUUID(), replaces: first.id, revision: base, question, state: "answered", body: answer }
  assert.equal(await recordDraftingDecision(pool, scope, second), "saved")
  await button(form, "Save proposal").click()
  await form.getByRole("alert").getByText(/^This answer changed/).waitFor()
  assert.equal((await readClauseProposals(pool, scope, { clause })).entries.length, 0)
  await form.goto(formUrl.href)
  await form.getByRole("alert").getByText(/^This answer changed/).waitFor()
  assert.equal(await button(form, "Save proposal").count(), 0)

  formUrl.searchParams.set("answer", second.id)
  await form.goto(formUrl.href)
  await form.getByLabel("Replacement wording", { exact: true }).fill("listed services without training")
  await reasonField.fill(reason)
  await form.getByLabel("Expected effect", { exact: true }).fill("Makes the limit of the scope clear.")
  const before = await readContract(pool, scope)
  await button(form, "Save proposal").click()
  await form.locator("#proposal-1").getByText(reason, { exact: true }).waitFor()
  assert(!new URL(form.url()).searchParams.has("answer"))
  const { entries: [proposal] } = await readClauseProposals(pool, scope, { clause })
  assert.deepEqual([proposal.number, proposal.original, proposal.reason, proposal.status], [1, "listed services", reason, "proposed"])
  assert.deepEqual(await readContract(pool, scope), before)
  assert.equal((await listDraftingDecisions(pool, scope)).find(item => item.question === question).id, second.id)
  assert.deepEqual(await absentAnswers(scope), [second.id])

  // Incomplete, forged and misplaced answer links open no form.
  const status = async (page, change) => {
    const url = new URL(formUrl.href)
    for (const [key, value] of Object.entries(change)) value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
    return (await page.request.get(url.href)).status()
  }
  assert.equal(await status(owner, { answer: null }), 404)
  assert.equal(await status(owner, { question: null }), 404)
  assert.equal(await status(owner, { from: null, to: null }), 404)
  for (const [where, reference] of [
    [clause, { question, id: randomUUID() }], [clause, { question: "unknown", id: second.id }], [otherClause, { question, id: second.id }],
  ]) assert.equal(await readCurrentDraftingAnswer(pool, scope, where, reference), null)
  const otherScope = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, otherScope, "Unrelated synthetic contract", { id: "sow", version: 1 }))
  const otherDraft = (await readContract(pool, otherScope)).draft
  const sameHeading = otherDraft.order.find(id => otherDraft.clauses[id].attrs.title === "Scope and deliverables")
  assert.equal(await readCurrentDraftingAnswer(pool, otherScope, sameHeading, { question, id: second.id }), null)

  // A reviewer reads the proposal but never the answer behind it.
  await owner.goto(project + "/people")
  const reviewer = await browser.newPage()
  reviewer.setDefaultTimeout(7500)
  const colleague = { name: "Answer reviewer", email: "answer-reviewer@example.test", role: "reviewer", password }
  await registerColleague(owner, reviewer, colleague)
  await enrolFirstSession(reviewer, { origin, ...colleague })
  const access = (await listProjectAccess(pool, scope)).find(row => row.email === colleague.email)
  const reviewerScope = { ...scope, actorId: access.id }
  assert.equal(await status(reviewer, {}), 404)
  assert.equal(await readCurrentDraftingAnswer(pool, reviewerScope, clause, { question, id: second.id }), null)
  assert.deepEqual(await absentAnswers(reviewerScope), [])
  await reviewer.goto(contract + "/proposals?clause=" + clause)
  await reviewer.locator("#proposal-1").getByText(reason, { exact: true }).waitFor()
  assert.equal(await reviewer.getByText(answer, { exact: true }).count(), 0)

  // An answer that does not fit is shown in full beside an empty reason.
  const third = { ...second, id: randomUUID(), replaces: second.id, body: longAnswer }
  assert.equal(await recordDraftingDecision(pool, scope, third), "saved")
  formUrl.searchParams.set("answer", third.id)
  await form.goto(formUrl.href)
  await form.getByText(longAnswer, { exact: true }).waitFor()
  assert.equal(await reasonField.inputValue(), "")

  // Rationale settles an answer. Only the edited clause clears a mark.
  const elsewhere = structuredClone(before.draft)
  elsewhere.clauses[otherClause].content = [{ type: "paragraph", content: [{ type: "text", text: "Changed elsewhere." }] }]
  await save(base, elsewhere)
  assert.deepEqual(await absentAnswers(scope), [third.id])
  assert.equal(await recordClauseRationale(pool, scope, {
    id: randomUUID(), clause, revision: base, replaces: null, outcome: "keep", reason, sources: [], decision: { question, id: third.id },
  }), "saved")
  assert.deepEqual(await absentAnswers(scope), [])
  const fourth = { ...third, id: randomUUID(), replaces: third.id, revision: base + 1, body: answer }
  assert.equal(await recordDraftingDecision(pool, scope, fourth), "saved")
  assert.deepEqual(await absentAnswers(scope), [fourth.id])
  const edited = structuredClone(elsewhere)
  edited.clauses[clause].content.push({ type: "paragraph", content: [{ type: "text", text: "Training is excluded." }] })
  await save(base + 1, edited)
  assert.deepEqual(await absentAnswers(scope), [])

  // A selection in unsaved wording waits for the save instead of opening a form for other text.
  await owner.goto(contract + "?clause=" + clause)
  await openPanelTab(owner, "Questions")
  await questions.getByText("Saved decisions (2)", { exact: true }).click()
  await owner.context().setOffline(true)
  await target.evaluate(node => {
    const { editor } = node.closest(".tiptap")
    const start = editor.view.posAtDOM(node.querySelector("p"), 0)
    editor.chain().insertContentAt(start, "Today ").setTextSelection({ from: start, to: start + 5 }).run()
  })
  await propose.click()
  await card.getByText("Wait until the draft is saved, then choose this button again.", { exact: true }).waitFor()
  assert.equal(owner.context().pages().length, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
