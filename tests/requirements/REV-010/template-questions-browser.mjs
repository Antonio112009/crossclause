// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openOrganisationDraftingQuestions } from "../../../src/server/open-drafting-questions.ts"
import { recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectTemplate, publishProjectTemplateVersion, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity } from "../../../src/server/snapshot-integrity.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const languageQuestion = "Which language should the parties use for the contract?"
const datesQuestion = "Which commercial dates or triggers have the parties agreed?"
const currencyQuestion = "Which currency will the parties use for payment?"
const answer = "Confirm English with the fictional client before sending the draft."
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reviewer = await browser.newPage()
  owner.setDefaultTimeout(10000)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = {
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    organisationId: new URL(organisation).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(),
  }
  const project = organisation + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const source = { id: randomUUID(), version: 1 }
  const outline = { name: "Synthetic supply terms", purpose: "", headings: ["Key commercial dates or triggers"],
    requiredFields: ["documentLanguage", "commercialDates", "paymentCurrency"] }
  assert(await createProject(pool, scope, scope.projectId, "Required inputs project"))
  assert(await createProjectTemplate(pool, scope, source.id, outline))
  assert(await createContractFromProjectTemplate(pool, scope, "Synthetic supply draft", source, null))

  const initialBrief = { paymentBasis: "Synthetic fixed fee", paymentTiming: "other" }
  assert.equal((await changeContractDraftingBrief(pool, scope, { base: 1, requestId: randomUUID(), brief: initialBrief })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Open inputs" })
  assert(snapshot)
  const decide = (actor, question) => recordDraftingDecision(pool, actor, {
    id: randomUUID(), replaces: null, revision: 2, question, state: "answered", body: answer,
  })
  assert.equal(await decide(scope, "template-input-otherparty"), "unavailable")
  assert.equal(await decide(scope, "payment-preparation-currency"), "unavailable")
  const currentFields = async () => (await openOrganisationDraftingQuestions(pool, scope))
    .find(draft => draft.contractId === scope.contractId).questions.flatMap(question =>
      question.projectTemplateField ? [question.projectTemplateField] : [])
  assert.deepEqual(await currentFields(), ["documentLanguage", "paymentCurrency", "commercialDates"])

  await owner.goto(organisation + "/questions")
  for (const prompt of [languageQuestion, datesQuestion, currencyQuestion]) {
    await owner.getByText(prompt, { exact: true }).waitFor()
    assert.equal(await owner.getByText(prompt, { exact: true }).count(), 1)
  }
  const reviewUrl = contract + "/checks?snapshot=" + snapshot.id
  const reviewQuestions = page => page.getByRole("region", { name: "Open and deferred drafting questions", exact: true })
  await owner.goto(reviewUrl)
  await reviewQuestions(owner).getByText(languageQuestion, { exact: true }).waitFor()
  await reviewQuestions(owner).getByText(datesQuestion, { exact: true }).waitFor()

  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  const questions = owner.locator(".drafting-questions")
  const primary = questions.locator(":scope > .drafting-question")
  await button(questions, "Interview entire draft").click()
  await primary.getByText(languageQuestion, { exact: true }).waitFor()
  const openBrief = primary.getByRole("link", { name: "Open field in drafting brief" })
  const [brief] = await Promise.all([owner.context().waitForEvent("page"), openBrief.click()])
  await brief.waitForURL(contract + "/settings#brief-documentLanguage")
  await brief.locator("#brief-documentLanguage").waitFor()
  await owner.bringToFront()
  await questions.getByText(/^Upcoming questions/).click()
  await questions.getByText(datesQuestion, { exact: true }).waitFor()
  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill(answer)
  await button(primary, "Save answer").click()
  await primary.getByText(currencyQuestion, { exact: true }).waitFor()
  const afterAnswer = await readContract(pool, scope)
  assert.equal(afterAnswer.revision, 2)
  assert.deepEqual(afterAnswer.draftingBrief, initialBrief)
  const afterAnswerReview = await readSnapshotIntegrity(pool, scope, snapshot.id)
  assert.equal(afterAnswerReview.templateInputs.fields.find(field => field.name === "documentLanguage").status, "Open")
  assert.equal(afterAnswerReview.questionPrompts.find(question => question.projectTemplateField === "commercialDates").target, undefined)
  assert.deepEqual(await currentFields(), ["paymentCurrency", "commercialDates"])

  assert.equal(await publishProjectTemplateVersion(pool, scope, source, {
    availabilityVersion: 0, requestId: randomUUID(), outline: { ...outline, requiredFields: ["otherParty"] },
  }), 2)
  assert.equal(await setProjectTemplateAvailability(pool, scope, source, { base: 0, requestId: randomUUID(), withdrawn: true }), "saved")
  assert.deepEqual(await currentFields(), ["paymentCurrency", "commercialDates"])
  await brief.bringToFront()
  await brief.locator("#brief-documentLanguage").fill("English")
  await brief.locator("#brief-paymentCurrency").fill("GBP")
  await brief.locator('input[name="notApplicable"][value="commercialDates"]').check()
  await button(brief, "Save drafting brief").click()
  await owner.bringToFront()
  await primary.getByText("What have the parties agreed to deliver?", { exact: true }).waitFor()
  assert.equal(await questions.getByText(datesQuestion, { exact: true }).count(), 0)
  const saved = await readContract(pool, scope)
  assert.deepEqual(saved.draft, afterAnswer.draft)
  assert.deepEqual(saved.draftingBrief, { ...initialBrief, documentLanguage: "English", paymentCurrency: "GBP", notApplicable: ["commercialDates"] })
  assert.deepEqual(await currentFields(), [])

  await button(questions, "Return to question list").click()
  await questions.getByText("Saved decisions (1)", { exact: true }).click()
  await questions.getByText(answer, { exact: true }).waitFor()
  const historyLink = await questions.getByRole("link", { name: "Decision history for " + languageQuestion + " (opens in a new tab)" })
    .getAttribute("href")
  assert(historyLink)
  await owner.goto(new URL(historyLink, origin).href)
  await owner.getByText(languageQuestion, { exact: true }).first().waitFor()

  await owner.goto(reviewUrl)
  await reviewQuestions(owner).getByText(datesQuestion, { exact: true }).waitFor()
  await reviewQuestions(owner).getByText(currencyQuestion, { exact: true }).waitFor()
  assert.equal(await reviewQuestions(owner).getByText(answer, { exact: true }).count(), 0)
  // A reconnected editor can receive just the latest revision. Skip the brief event
  // once before a remote edit and again to force a conflict with a local edit.
  await owner.addInitScript(() => {
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args)
        this.addEventListener("revision", event => {
          if (["4", "6"].includes(event.lastEventId)) event.stopImmediatePropagation()
        })
      }
    }
  })
  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await button(questions, "Interview entire draft").click()
  await primary.getByText("What have the parties agreed to deliver?", { exact: true }).waitFor()
  const reopen = { ...saved.draftingBrief }
  delete reopen.paymentCurrency
  assert.equal((await changeContractDraftingBrief(pool, scope, { base: 3, requestId: randomUUID(), brief: reopen })).revision, 4)
  const next = structuredClone(saved.draft)
  next.clauses[next.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Delivery due on Friday." }] }]
  assert.equal((await saveContract(pool, scope, { base: 4, requestId: randomUUID(), draft: next })).revision, 5)
  const paragraph = owner.getByTestId("canvas").locator(".clause-body p").first()
  await owner.getByTestId("canvas").getByText("Delivery due on Friday.", { exact: true }).waitFor()
  await primary.getByText(currencyQuestion, { exact: true }).waitFor()

  assert.equal((await changeContractDraftingBrief(pool, scope, { base: 5, requestId: randomUUID(), brief: saved.draftingBrief })).revision, 6)
  await paragraph.click()
  await owner.keyboard.press("End")
  await owner.keyboard.insertText(" Keep the receipt.")
  await primary.getByText("What have the parties agreed to deliver?", { exact: true }).waitFor()
  await owner.getByText("Revision 7", { exact: true }).waitFor({ state: "attached" })
  const resolved = await readContract(pool, scope)
  assert.equal(resolved.revision, 7)
  assert.deepEqual(resolved.draftingBrief, saved.draftingBrief)
  assert.equal(resolved.draft.clauses[next.order[0]].content[0].content[0].text, "Delivery due on Friday. Keep the receipt.")

  await owner.goto(project + "/people")
  const invitee = { email: "reviewer@example.test", name: "Synthetic reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, invitee)
  await enrolFirstSession(reviewer, { origin, ...invitee })
  const colleague = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  const reviewScope = { ...scope, actorId: colleague.id }
  assert.deepEqual((await readContract(pool, reviewScope, 2)).requiredTemplateFields, [])
  assert.equal(await decide(reviewScope, "template-input-commercialdates"), "unavailable")
  assert.equal((await reviewer.goto(reviewUrl)).status(), 200)
  assert.equal(await reviewQuestions(reviewer).count(), 0)
  assert.equal(await reviewer.getByText(datesQuestion, { exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
