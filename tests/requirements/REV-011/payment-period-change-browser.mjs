// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, changeContractReviewDates, createContract, readContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import {
  listDraftingDecisions, listUnsettledAnswers, readCurrentDraftingAnswer, recordDraftingDecision,
} from "../../../src/server/drafting-decisions.ts"
import { openOrganisationDraftingQuestions } from "../../../src/server/open-drafting-questions.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const periodKey = "payment-inspection-period"
const silenceKey = "payment-inspection-no-response"
const silenceQuestion = "What should happen if the client gives no response before the inspection period ends?"
const previousAnswer = "Private instruction to send a reminder when there is no response."
const changeMessage = "The inspection period changed after this decision. Review what happens if the client does not respond."
const decision = (scope, question, revision) => listDraftingDecisions(pool, scope, revision)
  .then(items => items.find(entry => entry.question === question))
const button = (page, name) => page.getByRole("button", { name, exact: true })
const ans = (scope, question, revision, body, replaces = null) => recordDraftingDecision(pool, scope, {
  id: randomUUID(), replaces, revision, question, state: "answered", body,
})
const checklist = page => page.getByRole("region", { name: "Open and deferred drafting questions", exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = {
    organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic inspection project"))
  assert(await createContract(pool, scope, "Synthetic inspection agreement", { id: "sow", version: 1 }))
  const project = organisation + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const { draft } = await readContract(pool, scope)
  const clause = draft.order.find(id => draft.clauses[id].attrs.title === "Acceptance")
  assert(clause)
  const selectedClause = contract + "?clause=" + clause

  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 1, brief: { paymentTiming: "after-acceptance" },
  })).revision, 2)
  assert.equal(await ans(scope, periodKey, 2, "Five business days."), "saved")
  assert.equal(await ans(scope, silenceKey, 2, previousAnswer), "saved")
  const baseline = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Five-day inspection" })
  const originalDecision = await decision(scope, silenceKey)
  assert.equal(originalDecision.needsReview, false)
  assert.equal(await readCurrentDraftingAnswer(pool, scope, clause, { question: silenceKey, id: originalDecision.id }), previousAnswer)
  assert(baseline)
  const reviewUrl = snapshot => contract + "/checks?snapshot=" + snapshot.id
  const updateDate = async base => {
    const saved = await changeContractReviewDates(pool, scope, {
      requestId: randomUUID(), base, dates: { execution: "2027-01-0" + base, assessment: null },
    })
    assert.equal(saved.revision, base + 1)
  }

  await updateDate(2)
  assert.equal(await ans(scope, periodKey, 3, "five business days.", (await decision(scope, periodKey)).id), "saved")
  assert.equal((await decision(scope, silenceKey)).needsReview, false)

  await updateDate(3)
  assert.equal(await ans(scope, periodKey, 4, "Ten business days.", (await decision(scope, periodKey)).id), "saved")
  assert.equal((await decision(scope, silenceKey)).needsReview, true)
  assert.equal(await readCurrentDraftingAnswer(pool, scope, clause, { question: silenceKey, id: originalDecision.id }), null)
  assert(!(originalDecision.id in await listUnsettledAnswers(pool, scope)))
  assert.equal((await decision(scope, silenceKey, 2)).needsReview, false)
  const changed = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Ten-day inspection" })
  assert(changed)

  await owner.goto(organisation + "/questions")
  const open = owner.getByRole("region", { name: "Drafting questions", exact: true })
  await open.getByText(silenceQuestion, { exact: false }).waitFor()
  await open.getByText("Review after period change", { exact: false }).waitFor()
  assert.equal(await open.getByText(previousAnswer, { exact: false }).count(), 0)
  const queued = (await openOrganisationDraftingQuestions(pool, scope)).find(item => item.contractId === scope.contractId)
  assert.equal(queued.questions.find(item => item.id === silenceKey).needsReview, true)

  await owner.goto(reviewUrl(changed))
  await checklist(owner).getByText(changeMessage, { exact: true }).waitFor()
  assert.equal(await checklist(owner).getByText(previousAnswer, { exact: true }).count(), 0)
  await owner.goto(reviewUrl(baseline))
  await checklist(owner).waitFor()
  assert.equal(await checklist(owner).getByText(silenceQuestion, { exact: true }).count(), 0)

  await updateDate(4)
  await owner.goto(selectedClause)
  const pane = owner.locator(".drafting-questions")
  await openPanelTab(owner, "Questions")
  const card = pane.locator(".drafting-question").filter({ has: owner.getByText(silenceQuestion, { exact: true }) })
  await card.getByText(changeMessage, { exact: true }).waitFor()
  await card.locator(".clause-note-body").getByText(previousAnswer, { exact: true }).waitFor()
  await card.getByRole("link", { name: "Open recorded revision 2", exact: true }).waitFor()
  await pane.getByLabel("Guidance level", { exact: true }).selectOption("Silent")
  await pane.getByText("Saved decisions (2)", { exact: true }).click()
  await pane.locator(".clause-note-body").getByText(previousAnswer, { exact: true }).filter({ visible: true }).waitFor()
  await pane.getByLabel("Guidance level", { exact: true }).selectOption("Essential")
  const openCard = pane.locator(":scope > .drafting-question")
  await openCard.getByText(changeMessage, { exact: true }).waitFor()
  await openCard.getByText("Update decision", { exact: true }).click()
  assert.equal(await openCard.getByLabel("Answer or reason", { exact: true }).inputValue(), previousAnswer)
  await button(openCard, "Save answer").click()
  await pane.getByText("Saved decisions (2)", { exact: true }).waitFor()
  const saved = await decision(scope, silenceKey)
  assert.equal(saved.revision, 5)
  assert.equal(saved.body, previousAnswer)
  assert.equal(saved.needsReview, false)
  assert.equal((await decision(scope, silenceKey, 4)).needsReview, true)
  assert.equal((await decision(scope, silenceKey, 2)).id, originalDecision.id)

  await owner.goto(project + "/people")
  const invite = { email: "inspection-reader@example.test", name: "Inspection Reader", role: "reader", password }
  await registerColleague(owner, reader, invite)
  await enrolFirstSession(reader, { origin, ...invite })
  await reader.goto(selectedClause)
  assert.equal(await reader.locator(".drafting-questions").count(), 0)
  assert.equal((await reader.request.get(reviewUrl(changed))).status(), 404)

  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 5, brief: { paymentTiming: "full-prepayment" },
  })).revision, 6)
  await owner.goto(organisation + "/questions")
  await owner.getByRole("heading", { name: "Open drafting questions", exact: true }).waitFor()
  assert.equal(await owner.getByText(silenceQuestion, { exact: false }).count(), 0)
  assert.equal((await decision(scope, silenceKey)).id, saved.id)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
