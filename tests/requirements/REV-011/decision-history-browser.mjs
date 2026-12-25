// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readClauseRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { changeContractDraftingBrief, createContract, readContract } from "../../../src/server/contracts.ts"
import { readDraftingDecisionHistory, recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const question = "scope-exclusions"
const earlierQuestion = "payment-inspection-period"
const firstAnswer = "Initial private exclusions for the installation."
const historicalReason = "A previously agreed inspection window."
const latestAnswer = "Current exclusions agreed with the drafting editor."
const longAnswer = "A detailed internal scope decision. ".repeat(65).trim()
const confirmedReason = "The agreed scope excludes third-party installation."
const events = page => page.getByRole("list", { name: "Recorded decisions", exact: true })
const pageTitle = page => page.getByRole("heading", { name: "Drafting decision history", exact: true })
const useAnswer = row => row.getByRole("link", { name: "Use answer in clause rationale", exact: true })
const openSource = page => page.getByRole("link", { name: "Open source decision", exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, editor, reader, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)

  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
  }
  assert(await createProject(pool, scope, scope.projectId, "Drafting history project"))
  assert(await createContract(pool, scope, "Synthetic installation decision history", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const history = contract + "/decisions"
  const questionHistory = history + "?question=" + question
  const versions = contract + "/versions"
  await owner.goto(versions)
  await owner.getByRole("link", { name: "Drafting decision history", exact: true }).click()
  await owner.waitForURL(history)
  await owner.getByText("No recorded decisions here yet.", { exact: true }).waitFor()

  for (const [page, role] of [[editor, "editor"], [reader, "reader"]]) {
    const colleague = { email: "history-" + role + "@example.test", name: "History " + role, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  const lastEnrolment = performance.now()

  const grant = (await listProjectAccess(pool, scope)).find(row => row.email === "history-editor@example.test")
  assert(grant)
  const editorScope = { ...scope, actorId: grant.id }
  const first = { id: randomUUID(), replaces: null, revision: 1, question, state: "answered", body: firstAnswer }
  assert.equal(await recordDraftingDecision(pool, scope, first), "saved")
  assert.equal(await recordDraftingDecision(pool, scope, first), "saved")
  const withInspection = await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 1, brief: { paymentTiming: "after-acceptance" },
  })
  assert.equal(withInspection.revision, 2)
  const earlier = { id: randomUUID(), replaces: null, revision: 2, question: earlierQuestion, state: "deferred", body: historicalReason }
  assert.equal(await recordDraftingDecision(pool, scope, earlier), "saved")
  const changedTiming = await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 2, brief: { paymentTiming: "full-prepayment" },
  })
  assert.equal(changedTiming.revision, 3)

  let replaces = first.id
  const states = ["deferred", "reopened", "inapplicable"]
  for (let index = 0; index < 20; index++) {
    const id = randomUUID()
    const last = index === 19
    assert.equal(await recordDraftingDecision(pool, last ? editorScope : scope, {
      id, replaces, revision: 3, question, state: states[index] ?? "answered",
      body: last ? latestAnswer : index === 18 ? longAnswer : "Intermediate private decision " + index,
    }), "saved")
    replaces = id
  }

  await owner.goto(contract)
  const questions = owner.locator(".drafting-questions")
  await openPanelTab(owner, "Questions")
  await questions.getByText(/^Saved decisions \(/).click()
  const card = questions.getByRole("listitem").filter({ hasText: "What is outside scope?" })
  await card.getByText("Update decision", { exact: true }).click()
  const answer = card.getByLabel("Answer or reason", { exact: true })
  await answer.fill("Unfinished answer must stay in the working tab.")
  const openingRationale = owner.waitForEvent("popup")
  await useAnswer(card).click()
  const directRationale = await openingRationale
  directRationale.setDefaultTimeout(7500)
  const directReason = directRationale.getByLabel("Reason", { exact: true })
  await directReason.waitFor()
  assert.equal(await directReason.inputValue(), latestAnswer)
  assert.equal(await answer.inputValue(), "Unfinished answer must stay in the working tab.")
  await directRationale.close()
  const opened = owner.waitForEvent("popup")
  await card.getByRole("link", { name: /^Decision history for What is outside scope/ }).click()
  const timeline = await opened
  timeline.setDefaultTimeout(7500)
  await timeline.waitForURL(questionHistory)
  await pageTitle(timeline).waitFor()
  assert.equal(await answer.inputValue(), "Unfinished answer must stay in the working tab.")
  assert.equal(owner.url(), contract)

  const rows = events(timeline).getByRole("listitem")
  assert.equal(await rows.count(), 20)
  await rows.first().getByText(latestAnswer, { exact: true }).waitFor()
  await rows.first().getByText(/Answered · History editor/).waitFor()
  assert.match(await rows.first().locator("time").innerText(), /UTC$/)
  assert(Number.isFinite(Date.parse(await rows.first().locator("time").getAttribute("datetime"))))
  assert.equal(await events(timeline).getByText(historicalReason, { exact: true }).count(), 0)
  for (const status of ["Inapplicable", "Reopened", "Deferred"]) {
    await rows.filter({ hasText: new RegExp(status + " · Browser Owner") }).waitFor()
  }
  assert.equal(await useAnswer(rows.filter({ hasText: /Deferred · Browser Owner/ })).count(), 0)
  await useAnswer(rows.filter({ hasText: longAnswer })).click()
  const reasonField = timeline.getByLabel("Reason", { exact: true })
  await reasonField.waitFor()
  assert.equal(await reasonField.inputValue(), "")
  await timeline.getByText(longAnswer, { exact: true }).waitFor()
  await timeline.getByRole("link", { name: "Cancel and return to rationale", exact: true }).click()
  await timeline.getByText("No rationale has been recorded.", { exact: true }).waitFor()
  await timeline.goto(questionHistory)

  const older = timeline.getByRole("link", { name: "Older decisions", exact: true })
  const oldHref = new URL(await older.getAttribute("href"), origin).href
  await older.click()
  await timeline.waitForURL(oldHref)
  assert.equal(await rows.count(), 1)
  await rows.first().getByText(firstAnswer, { exact: true }).waitFor()
  const clause = rows.first().getByRole("link", { name: "Open recorded clause in revision 1", exact: true })
  assert.match(await clause.getAttribute("href"), /\?revision=1&clause=clause-[a-f0-9-]+$/)
  assert.equal(await older.count(), 0)
  const fromAnswer = new URL(await useAnswer(rows.first()).getAttribute("href"), origin)
  const clauseId = fromAnswer.searchParams.get("clause")
  assert(clauseId)
  assert(!decodeURIComponent(fromAnswer.href).includes(firstAnswer))
  assert.equal(fromAnswer.searchParams.get("answer"), first.id)
  const forged = new URL(fromAnswer)
  forged.searchParams.set("revision", "3")
  assert.equal((await owner.request.get(forged.href)).status(), 404)
  const current = await readContract(pool, scope)
  const differentClause = current.draft.order.find(id => id !== clauseId)
  assert(differentClause)
  forged.searchParams.set("revision", "1")
  forged.searchParams.set("clause", differentClause)
  assert.equal((await owner.request.get(forged.href)).status(), 404)
  const otherScope = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, otherScope, "Unrelated synthetic contract", { id: "sow", version: 1 }))
  const otherClause = (await readContract(pool, otherScope)).draft.order[0]

  await useAnswer(rows.first()).click()
  await timeline.getByRole("heading", { name: "Saved wording · Revision 1", exact: true }).waitFor()
  await timeline.getByText(/including project reviewers/).waitFor()
  assert.equal(await reasonField.inputValue(), firstAnswer)
  await reasonField.fill(confirmedReason)
  await timeline.getByRole("button", { name: "Save rationale", exact: true }).click()
  await timeline.waitForURL(url => url.hash.startsWith("#rationale-"))
  const rationaleUrl = timeline.url().split("#", 1)[0]
  assert(!new URL(rationaleUrl).searchParams.has("answer"))
  const id = new URL(timeline.url()).hash.slice("#rationale-".length)
  const source = { question, id: first.id }
  const savedReason = { id, clause: clauseId, revision: 1, replaces: null, reason: confirmedReason, outcome: "keep", sources: [], decision: source }
  assert.equal(await recordClauseRationale(pool, scope, savedReason), "saved")
  assert.equal(await recordClauseRationale(pool, scope, { ...savedReason, decision: undefined }), "conflict")
  assert.equal(await recordClauseRationale(pool, scope, { ...savedReason, id: randomUUID(), revision: 3 }), "unavailable")
  assert.equal(await recordClauseRationale(pool, scope, { ...savedReason, id: randomUUID(), clause: differentClause }), "unavailable")
  assert.equal(await recordClauseRationale(pool, otherScope, { ...savedReason, id: randomUUID(), clause: otherClause }), "unavailable")
  assert.equal(await recordClauseRationale(pool, scope, { ...savedReason, id: randomUUID(), decision: undefined, replaces: id }), "saved")
  const rationale = await readClauseRationale(pool, scope, { clause: clauseId, revision: 1 })
  assert.equal(rationale.entries.length, 2)
  assert(rationale.entries.every(entry => entry.decision?.id === first.id && entry.decision.question === question))
  assert.deepEqual(await readContract(pool, scope), current)
  await editor.goto(rationaleUrl)
  await editor.getByText(confirmedReason, { exact: true }).first().waitFor()
  await openSource(editor).first().click()
  await editor.waitForURL(url => url.searchParams.get("entry") === first.id)
  await events(editor).getByText(firstAnswer, { exact: true }).waitFor()
  assert.equal(await events(editor).getByText(latestAnswer, { exact: true }).count(), 0)

  await timeline.goto(oldHref)
  await timeline.getByRole("link", { name: "Newest decisions", exact: true }).click()
  await timeline.waitForURL(questionHistory)

  const wrongCursor = new URL(questionHistory)
  wrongCursor.searchParams.set("before", earlier.id)
  wrongCursor.searchParams.set("beforeQuestion", earlierQuestion)
  assert.equal((await owner.request.get(wrongCursor.href)).status(), 404)

  await timeline.getByRole("link", { name: "History across all questions", exact: true }).click()
  await timeline.waitForURL(history)
  await older.click()
  await rows.first().getByText(historicalReason, { exact: true }).waitFor()
  await rows.first().getByText("How long does the client have to inspect the work?", { exact: true }).waitFor()
  await rows.first().getByRole("link", { name: "Open recorded clause in revision 2", exact: true }).waitFor()
  await rows.last().getByText(firstAnswer, { exact: true }).waitFor()

  const reviewerAccount = { email: "history-reviewer@example.test", name: "History reviewer", role: "reviewer", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reviewer, reviewerAccount)
  // The fixture's accounts share the authenticator enrolment rate limit on loopback.
  await delay(Math.max(0, 10_100 - (performance.now() - lastEnrolment)))
  await enrolFirstSession(reviewer, { origin, ...reviewerAccount })
  assert.equal((await reader.request.get(history)).status(), 404)
  assert.equal((await reviewer.request.get(questionHistory)).status(), 404)
  assert.equal((await reviewer.request.get(editor.url())).status(), 404)
  assert.equal((await reviewer.request.get(fromAnswer.href)).status(), 404)
  await reviewer.goto(rationaleUrl)
  await reviewer.getByText(confirmedReason, { exact: true }).first().waitFor()
  assert.equal(await openSource(reviewer).count(), 0)
  assert.equal(await reviewer.getByText(firstAnswer, { exact: true }).count(), 0)
  assert.equal((await reader.request.get(oldHref)).status(), 404)
  assert.equal((await editor.request.get(oldHref)).status(), 200)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await owner.request.get(oldHref)).status(), 200)
  assert.equal((await editor.request.get(oldHref)).status(), 200)
  assert.equal((await owner.request.get(fromAnswer.href)).status(), 404)
  assert.equal(await recordClauseRationale(pool, scope, { ...savedReason, id: randomUUID() }), "unavailable")
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  assert.equal((await editor.request.get(oldHref)).status(), 404)
  assert.equal(await readDraftingDecisionHistory(pool, editorScope, {}), null)
  await owner.goto(history)
  await pageTitle(owner).waitFor()
  await events(owner).getByText(latestAnswer, { exact: true }).waitFor()
  assert.equal(await useAnswer(events(owner)).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
