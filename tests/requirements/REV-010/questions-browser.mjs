// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { openOrganisationDraftingQuestions } from "../../../src/server/open-drafting-questions.ts"
import { readSnapshotIntegrity } from "../../../src/server/snapshot-integrity.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const guidance = page => page.locator("details.drafting-questions")
const canvas = page => page.getByTestId("canvas")
const scopePrompt = "What is outside scope?"
const acceptancePrompt = "What evidence will confirm acceptance?"
const changesPrompt = "Who decides on changes and extra work?"

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Drafting questions project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Drafting questions project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await owner.goto(project)
  await owner.getByRole("link", { name: "Browse starter templates", exact: true }).click()
  await owner.getByRole("link", { name: "Statement of Work (SOW)", exact: true }).click()
  const preview = owner.getByRole("region", { name: "Statement of Work (SOW)", exact: true })
  await preview.getByLabel("Contract title", { exact: true }).fill("Synthetic SOW with questions")
  await button(preview, "Create from this template").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const prompts = guidance(owner)
  const outline = owner.getByRole("navigation", { name: "Document outline", exact: true })
  const acceptance = outline.getByRole("button", { name: /Acceptance$/ })
  await prompts.getByText(scopePrompt, { exact: true }).waitFor()
  await acceptance.click()
  await prompts.getByText(acceptancePrompt, { exact: true }).waitFor()
  await prompts.getByText(/inspection period ends and any related payment becomes due/).waitFor()
  const answer = "The team sends a delivery receipt by email."
  await owner.keyboard.insertText(answer)
  await canvas(owner).getByText(answer, { exact: true }).waitFor()
  assert.equal(await owner.evaluate(() => document.activeElement?.classList.contains("tiptap")), true)
  await button(owner, "Insert clause reference").click()
  const linkForm = owner.getByRole("dialog", { name: "Insert clause reference", exact: true })
  await linkForm.getByLabel("Destination clause").selectOption({ label: "3. Milestones" })
  await button(linkForm, "Insert reference").click()
  const editor = canvas(owner).locator(".tiptap")
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const caret = await editor.evaluate(element => element.editor.state.selection.from)
  const questionCard = prompts.locator(":scope > .drafting-question")
  await questionCard.getByText("Record a decision", { exact: true }).click()
  const pendingAnswer = questionCard.getByLabel("Answer or reason", { exact: true })
  const privateAnswer = "Check whether the milestone table names the acceptance contact."
  await pendingAnswer.fill(privateAnswer)
  const source = button(questionCard, "Inspect Clause 3 · Milestones")
  await source.click()
  const inspector = owner.getByRole("complementary", { name: "Reference inspector", exact: true })
  await inspector.getByRole("heading", { name: "Milestones", exact: true }).waitFor()
  await prompts.waitFor({ state: "hidden" })
  await button(inspector, "Close inspector").click()
  await prompts.waitFor()
  assert.equal(await pendingAnswer.inputValue(), privateAnswer)
  await owner.waitForFunction(() => document.activeElement?.textContent?.trim() === "Inspect Clause 3 · Milestones")
  assert.equal(await editor.evaluate(element => element.editor.state.selection.from), caret)
  await questionCard.getByText("Record a decision", { exact: true }).click()

  await prompts.getByText("Drafting questions", { exact: true }).click()
  await outline.getByRole("button", { name: /Scope and deliverables$/ }).click()
  assert.equal(await prompts.evaluate(element => element.open), false)
  await prompts.getByText("Drafting questions", { exact: true }).click()
  await prompts.getByText(scopePrompt, { exact: true }).waitFor()
  await prompts.getByText("Other questions (2)", { exact: true }).click()
  await button(prompts, "Go to Change control").click()
  await prompts.locator(":scope > .drafting-question").getByText(changesPrompt, { exact: true }).waitFor()
  assert.equal(await outline.getByRole("button", { name: /Change control$/ }).getAttribute("aria-current"), "location")

  const level = prompts.getByLabel("Guidance level", { exact: true })
  assert.equal(await level.inputValue(), "Balanced")
  await level.selectOption("Essential")
  const currentQuestion = prompts.locator(":scope > .drafting-question")
  await currentQuestion.getByText(scopePrompt, { exact: true }).waitFor()
  assert.equal(await prompts.getByText(changesPrompt, { exact: true }).count(), 0)
  await acceptance.click()
  await currentQuestion.getByText(acceptancePrompt, { exact: true }).waitFor()
  await owner.reload()
  await owner.waitForFunction(() => document.querySelector('.drafting-question-settings select')?.value === "Essential")
  await outline.getByRole("button", { name: /Change control$/ }).click()
  await level.selectOption("Thorough")
  await prompts.getByText(scopePrompt, { exact: true }).waitFor()
  await prompts.getByText(acceptancePrompt, { exact: true }).waitFor()

  await currentQuestion.getByText("Record a decision", { exact: true }).click()
  const decision = "The parties will agree changes in the weekly meeting."
  await currentQuestion.getByLabel("Answer or reason", { exact: true }).fill(decision)
  await button(currentQuestion, "Save answer").click()
  await prompts.getByText("Saved decisions (1)", { exact: true }).waitFor()
  await level.selectOption("Essential")
  await prompts.getByText("Saved decisions (1)", { exact: true }).click()
  await prompts.locator(".clause-note-body").filter({ hasText: decision }).waitFor()
  await prompts.getByText("Saved decisions (1)", { exact: true }).click()
  await level.selectOption("Silent")
  await prompts.getByText(scopePrompt, { exact: true }).waitFor({ state: "hidden" })
  await prompts.getByText("Saved decisions (1)", { exact: true }).click()
  await prompts.locator(".clause-note-body").filter({ hasText: decision }).waitFor()
  await button(prompts, "Show open questions").click()
  await prompts.locator(":scope > .drafting-question").waitFor()
  await button(prompts, "Hide open questions").click()
  await prompts.locator(":scope > .drafting-question").waitFor({ state: "hidden" })
  await owner.reload()
  await button(prompts, "Show open questions").waitFor()
  assert.equal(await level.inputValue(), "Silent")
  await level.selectOption("Balanced")
  await prompts.getByText(scopePrompt, { exact: true }).waitFor()

  await level.selectOption("Essential")
  for (const prompt of [scopePrompt, acceptancePrompt]) {
    await currentQuestion.getByText(prompt, { exact: true }).waitFor()
    await currentQuestion.getByText("Record a decision", { exact: true }).click()
    await button(currentQuestion, "Defer").click()
  }
  await prompts.getByText("Every question has a recorded decision.", { exact: true }).waitFor()
  await prompts.getByText("Saved decisions (3)", { exact: true }).waitFor()

  await reader.goto(contract)
  await canvas(reader).getByText(answer).waitFor()
  assert.equal(await guidance(reader).count(), 0)
  await owner.emulateMedia({ media: "print" })
  await prompts.waitFor({ state: "hidden" })
  await owner.emulateMedia({ media: "screen" })
  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const xml = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(xml.includes(answer) && !xml.includes(scopePrompt) && !xml.includes(acceptancePrompt) && !xml.includes(changesPrompt))
  assert(!xml.includes(privateAnswer))
  await owner.getByRole("link", { name: "Versions", exact: true }).click()
  await owner.getByRole("link", { name: "Open revision 2", exact: true }).click()
  await canvas(owner).getByText(answer).waitFor()
  assert.equal(await guidance(owner).count(), 0)

  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const paymentQuestion = "How long does the client have to inspect the work?"
  const paymentFollowUp = "What starts the inspection period and how will the parties prove it?"
  const silenceQuestion = "What should happen if the client gives no response before the inspection period ends?"
  const silenceAnswer = "Private decision to discuss a reminder before treating delivery as accepted."
  const paymentAnswer = "The parties agreed to inspect within five business days of a delivery notice."
  async function setPaymentTiming(value) {
    await owner.goto(contract + "/settings")
    await owner.getByLabel("When payment is due", { exact: true }).selectOption(value)
    await button(owner, "Save drafting brief").click()
    await owner.waitForURL(contract)
  }

  await setPaymentTiming("after-acceptance")
  const conditional = await readContract(pool, scope)
  assert.equal(conditional.draftingBrief.paymentTiming, "after-acceptance")
  const before = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: conditional.revision, name: "Acceptance payment" })
  const beforeReport = await readSnapshotIntegrity(pool, scope, before.id)
  assert(beforeReport.questionPrompts.some(question => question.text === paymentQuestion))
  const openBefore = await openOrganisationDraftingQuestions(pool, scope)
  assert(openBefore.find(draft => draft.contractId === contractId).questions.some(question => question.text === paymentQuestion))
  await acceptance.click()
  await currentQuestion.getByText(paymentQuestion, { exact: true }).waitFor()
  await currentQuestion.getByText(/window affects when payment becomes due/).waitFor()
  await button(currentQuestion, "Inspect Clause 3 · Milestones").waitFor()
  await level.selectOption("Thorough")
  await prompts.getByText(paymentFollowUp, { exact: true }).waitFor()
  await currentQuestion.getByText("Record a decision", { exact: true }).click()
  await currentQuestion.getByLabel("Answer or reason", { exact: true }).fill(paymentAnswer)
  await button(currentQuestion, "Save answer").click()
  await prompts.getByText("Saved decisions (4)", { exact: true }).waitFor()
  await level.selectOption("Essential")
  await currentQuestion.getByText(silenceQuestion, { exact: true }).waitFor()
  await currentQuestion.getByText(/silence should count as acceptance, trigger a reminder or keep acceptance open/).waitFor()
  await currentQuestion.getByRole("button", { name: /Go to .*acceptance/i }).waitFor()
  await currentQuestion.getByText("Record a decision", { exact: true }).click()
  await currentQuestion.getByLabel("Answer or reason", { exact: true }).fill(silenceAnswer)
  await button(currentQuestion, "Save answer").click()
  await prompts.getByText("Saved decisions (5)", { exact: true }).waitFor()
  assert.equal(await canvas(owner).getByText(silenceAnswer, { exact: true }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, conditional.revision)

  const exitQuestion = "If the agreement ends before delivery, how should the parties account for the advance payment?"
  const exitDecision = "Private decision to account for completed fictional work before discussing the balance."
  const current = await readContract(pool, scope)
  const ending = "clause-" + randomUUID()
  current.draft.order.push(ending)
  current.draft.clauses[ending] = { type: "doc", attrs: { title: "Early termination" }, content: [{ type: "paragraph" }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: current.revision, draft: current.draft })).status, "saved")
  await setPaymentTiming("full-prepayment")
  await currentQuestion.getByText(exitQuestion, { exact: true }).waitFor()
  await currentQuestion.getByText(/charge for completed work and what happens to any remaining prepaid balance/).waitFor()
  await button(currentQuestion, "Go to Early termination").waitFor()
  assert.equal(await prompts.getByText(paymentFollowUp, { exact: true }).count(), 0)
  assert.equal(await prompts.getByText(paymentQuestion, { exact: true }).isVisible(), false)
  assert.equal(await prompts.getByText(silenceQuestion, { exact: true }).isVisible(), false)
  await prompts.getByText("Saved decisions (5)", { exact: true }).click()
  await prompts.getByText(paymentAnswer, { exact: true }).waitFor()
  await prompts.getByText(silenceAnswer, { exact: true }).waitFor()
  assert.equal(await prompts.getByText("Recorded under an earlier payment timing.", { exact: true }).count(), 2)
  const prepaidQuestions = (await openOrganisationDraftingQuestions(pool, scope)).find(draft => draft.contractId === contractId)
  assert.deepEqual(prepaidQuestions.questions.map(question => question.text), [exitQuestion])

  const prepaid = await readContract(pool, scope)
  const after = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: prepaid.revision, name: "Prepaid" })
  assert((await readSnapshotIntegrity(pool, scope, before.id)).questionPrompts.some(question => question.text === paymentQuestion))
  assert((await readSnapshotIntegrity(pool, scope, before.id)).questionPrompts.some(question => question.text === silenceQuestion))
  const prepaidReport = await readSnapshotIntegrity(pool, scope, after.id)
  assert(prepaidReport.questionPrompts.some(question => question.text === exitQuestion && question.target === ending))
  assert(!prepaidReport.questionPrompts.some(question => question.text === paymentQuestion || question.text === silenceQuestion))
  await currentQuestion.getByText("Record a decision", { exact: true }).click()
  await currentQuestion.getByLabel("Answer or reason", { exact: true }).fill(exitDecision)
  await button(currentQuestion, "Save answer").click()
  await prompts.getByText("Saved decisions (6)", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, prepaid.revision)
  assert.equal(await canvas(owner).getByText(exitDecision, { exact: true }).count(), 0)

  await setPaymentTiming("other")
  await prompts.getByText("Every question has a recorded decision.", { exact: true }).waitFor()
  assert.equal(await prompts.getByText(exitQuestion, { exact: true }).isVisible(), false)
  await prompts.getByText("Saved decisions (6)", { exact: true }).click()
  await prompts.getByText(exitDecision, { exact: true }).waitFor()
  assert.equal((await openOrganisationDraftingQuestions(pool, scope)).some(draft => draft.contractId === contractId), false)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
