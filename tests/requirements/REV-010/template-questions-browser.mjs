// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, createContractFromProjectTemplate, readContract } from "../../../src/server/contracts.ts"
import { openOrganisationDraftingQuestions } from "../../../src/server/open-drafting-questions.ts"
import { createProjectTemplate, publishProjectTemplateVersion, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity } from "../../../src/server/snapshot-integrity.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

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
  const questions = owner.locator("details.drafting-questions")
  const primary = questions.locator(":scope > .drafting-question")
  await button(questions, "Interview entire draft").click()
  await primary.getByText(languageQuestion, { exact: true }).waitFor()
  assert.equal(await primary.getByRole("link", { name: "Open drafting brief" }).getAttribute("href"),
    new URL(contract).pathname + "/settings#drafting-brief-title")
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
  assert.equal((await changeContractDraftingBrief(pool, scope, { base: 2, requestId: randomUUID(),
    brief: { ...initialBrief, documentLanguage: "English", paymentCurrency: "GBP", notApplicable: ["commercialDates"] },
  })).status, "saved")
  assert.deepEqual(await currentFields(), [])

  await owner.goto(contract)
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
  await owner.goto(project + "/people")
  const invitee = { email: "reviewer@example.test", name: "Synthetic reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, invitee)
  await enrolFirstSession(reviewer, { origin, ...invitee })
  assert.equal((await reviewer.goto(reviewUrl)).status(), 200)
  assert.equal(await reviewQuestions(reviewer).count(), 0)
  assert.equal(await reviewer.getByText(datesQuestion, { exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
