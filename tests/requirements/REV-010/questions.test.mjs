// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { contractDraftingQuestions, draftingQuestions } from "../../../src/lib/drafting-questions.ts"
import { findStarterVersion, starterTemplates } from "../../../src/lib/starter-templates.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-010 starter prompts have stable identities, recognised clauses and drafting reasons", () => {
  for (const starter of starterTemplates) {
    assert.equal(new Set(starter.questions.map(question => question.id)).size, starter.questions.length)
    assert(starter.questions.every(question => starter.clauses.includes(question.clause) && question.text && question.reason))
  }
  assert.equal(findStarterVersion("sow", 2_147_483_647), undefined)
})

test("REV-010 the active clause takes priority and ambiguous titles do not create arbitrary links", () => {
  const starter = findStarterVersion("sow", 1)
  const order = starter.clauses.map(() => `clause-${randomUUID()}`)
  const clauses = Object.fromEntries(order.map((id, index) => [id, { attrs: { title: starter.clauses[index] } }]))
  const draft = { order, clauses }
  const scope = order[1]
  const acceptance = order[4]
  const questions = draftingQuestions(starter.questions, draft, acceptance)
  assert.deepEqual(questions.map(({ id }) => id), ["acceptance-evidence", "scope-exclusions", "change-authority"])
  assert.equal(questions[0].target, acceptance)
  assert.equal(draftingQuestions(starter.questions, { ...draft, order: [...order].reverse() }, scope)[0].target, scope)

  const duplicate = `clause-${randomUUID()}`
  const ambiguous = { order: [duplicate, ...order], clauses: { ...clauses, [duplicate]: clauses[acceptance] } }
  assert.equal(draftingQuestions(starter.questions, ambiguous, acceptance).find(({ id }) => id === "acceptance-evidence").target, undefined)
  const removed = { ...draft, order: order.filter(id => id !== acceptance) }
  assert.equal(draftingQuestions(starter.questions, removed, scope).find(({ id }) => id === "acceptance-evidence").target, undefined)
})

test("REV-010 an unanswered material question from the active clause leads after earlier answers", () => {
  const starter = findStarterVersion("sow", 1)
  const order = starter.clauses.map(() => `clause-${randomUUID()}`)
  const clauses = Object.fromEntries(order.map((id, index) => [id, { attrs: { title: starter.clauses[index] } }]))
  const draft = { order, clauses }
  const ranked = draftingQuestions(contractDraftingQuestions("sow", 1, "after-acceptance"), draft, order[4])
  const answered = new Set(["payment-inspection-period", "payment-inspection-no-response"])
  const remaining = ranked.filter(question => !answered.has(question.id))
  assert.deepEqual(remaining.slice(0, 3).map(question => question.id),
    ["payment-inspection-start", "acceptance-evidence", "scope-exclusions"])
  assert.equal(remaining.find(question => question.material)?.id, "acceptance-evidence")
})

test("REV-010 the working editor surfaces the current starter question without taking focus in Chromium", () =>
  runBrowserFixture("tests/requirements/REV-010/questions-browser.mjs"))

test("REV-010 Deep Review and inspection evidence stay attached to authorised saved schedules and decisions", () =>
  runBrowserFixture("tests/requirements/REV-010/schedule-sources-browser.mjs"))
