// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { contractDraftingQuestions, draftingQuestions, openWorkspaceDraftingQuestions, schedulePrecedenceQuestion } from "../../../src/lib/drafting-questions.ts"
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
  const ranked = draftingQuestions(contractDraftingQuestions("sow", 1, { paymentTiming: "after-acceptance" }), draft, order[4])
  const answered = new Set(["payment-inspection-period", "payment-inspection-no-response"])
  const remaining = ranked.filter(question => !answered.has(question.id))
  assert.deepEqual(remaining.slice(0, 3).map(question => question.id),
    ["payment-inspection-start", "acceptance-evidence", "scope-exclusions"])
  assert.equal(remaining.find(question => question.material)?.id, "acceptance-evidence")
})

test("REV-010 explicit roles select one material question without guessing from ambiguous wording", () => {
  const select = ourRole => contractDraftingQuestions(null, null, { ourRole }).filter(question => question.roleSpecific)
  for (const role of ["Customer", " client ", "Заказчик"]) {
    assert.deepEqual(select(role).map(question => question.id), ["customer-change-authorisation"])
    assert.equal(select(role)[0].material, true)
  }
  for (const role of ["SUPPLIER", "Service provider", "Исполнитель"]) {
    assert.deepEqual(select(role).map(question => question.id), ["supplier-change-approval"])
  }
  for (const role of [undefined, "", "Prospective client", "Customer and supplier"]) assert.deepEqual(select(role), [])

  const first = "clause-" + randomUUID()
  const second = "clause-" + randomUUID()
  const clauses = { [first]: { attrs: { title: "Change control" } }, [second]: { attrs: { title: "Change requests" } } }
  const options = select("Customer")
  assert.equal(draftingQuestions(options, { order: [first], clauses }, first)[0].target, first)
  assert.equal(draftingQuestions(options, { order: [first, second], clauses }, first)[0].target, undefined)
})

test("REV-010 renamed and bilingual headings resolve once and competing headings leave the question unlinked", () => {
  const change = "clause-" + randomUUID()
  const competing = "clause-" + randomUUID()
  const candidates = contractDraftingQuestions(null, null, { ourRole: "Customer" }).filter(item => item.roleSpecific)
  const english = { attrs: { title: "  cHaNgE   requests ", originalTitle: "Untitled clause" } }
  assert.equal(draftingQuestions(candidates, { order: [change], clauses: { [change]: english } }, change)[0].target, change)

  const russian = { attrs: { title: "ПОРЯДОК   ИЗМЕНЕНИЙ", originalTitle: "Untitled clause" } }
  const [linked] = draftingQuestions(candidates, { order: [change], clauses: { [change]: russian } }, change)
  assert.equal(linked.target, change)
  assert.equal(linked.heading, russian.attrs.title)

  const both = { attrs: { ...russian.attrs, originalTitle: "Change control" } }
  const clauses = { [change]: both, [competing]: english }
  assert.equal(draftingQuestions(candidates, { order: [change], clauses }, change)[0].target, change)
  const [ambiguous] = draftingQuestions(candidates, { order: [change, competing], clauses }, change)
  assert.equal(ambiguous.target, undefined)
})

test("REV-010 Russian headings link every recognised topic", () => {
  const candidates = [...contractDraftingQuestions(null, null, { paymentTiming: "after-acceptance" }),
    ...contractDraftingQuestions(null, null, { paymentTiming: "full-prepayment" })]
  for (const [id, headings] of Object.entries({
    "general-agreed-scope": ["Объём работ", "ПРЕДМЕТ  ДОГОВОРА"],
    "general-completion-evidence": ["Приёмка", "приемка", "Сдача и приёмка"],
    "payment-inspection-period": ["Сдача и приёмка"],
    "general-missed-deadline": ["Просрочка", "Нарушение сроков"],
    "payment-prepaid-early-exit": ["Расторжение", "Срок и расторжение"],
  })) {
    const question = candidates.find(item => item.id === id)
    for (const title of headings) {
      const clause = "clause-" + randomUUID()
      const [linked] = draftingQuestions([question], { order: [clause], clauses: { [clause]: { attrs: { title } } } }, clause)
      assert.equal(linked.target, clause, `${id}: ${title}`)
    }
  }
})

test("REV-010 missing payment fields prompt only when the saved brief records timing and the other field", () => {
  const paymentBasis = "400 per completed batch"
  const paymentCurrency = "GBP"
  const specific = brief => contractDraftingQuestions(null, null, brief)
    .filter(question => question.paymentPreparation).map(({ id, material }) => ({ id, material }))
  const missingCurrency = { id: "payment-preparation-currency", material: true }
  const missingBasis = { id: "payment-preparation-basis", material: true }
  assert.deepEqual(specific({ paymentTiming: "after-acceptance", paymentBasis }), [missingCurrency])
  assert.deepEqual(specific({ paymentTiming: "full-prepayment", paymentCurrency }), [missingBasis])
  for (const brief of [{ paymentBasis }, { paymentCurrency }, { paymentTiming: "other" },
    { paymentTiming: "other", paymentBasis, paymentCurrency },
    { paymentTiming: "other", paymentBasis, notApplicable: ["paymentCurrency"] },
    { paymentTiming: "other", paymentCurrency, notApplicable: ["paymentBasis"] }]) {
    assert.deepEqual(specific(brief), [])
  }
  const question = contractDraftingQuestions(null, null, { paymentTiming: "other", paymentBasis })
    .find(item => item.paymentPreparation)
  const clause = "clause-" + randomUUID()
  const clauses = { [clause]: { attrs: { title: "Стоимость и порядок оплаты" } } }
  assert.equal(draftingQuestions([question], { order: [clause], clauses }, clause)[0].target, clause)
})

test("REV-010 the working editor surfaces the current starter question without taking focus in Chromium", () =>
  runBrowserFixture("tests/requirements/REV-010/questions-browser.mjs"))

test("REV-010 quiet or closed guidance follows the draft and leaves the approval review complete", () =>
  runBrowserFixture("tests/requirements/REV-010/quiet-guidance-browser.mjs"))

test("REV-010 Deep Review and inspection evidence stay attached to authorised saved schedules and decisions", () =>
  runBrowserFixture("tests/requirements/REV-010/schedule-sources-browser.mjs"))


test("REV-010 open counts exclude untouched and deferred Deep Review prompts but include reopened ones", () => {
  const candidates = contractDraftingQuestions(null, null, {}, { deepReview: true })
  const ordinary = candidates.filter(question => !question.deepReview).map(question => question.id)
  const open = decisions => openWorkspaceDraftingQuestions(candidates, decisions).map(question => question.id)
  for (const state of ["answered", "inapplicable", "deferred"]) {
    assert.deepEqual(open([{ question: schedulePrecedenceQuestion, state, needsReview: false }]), ordinary)
  }
  assert.deepEqual(open([]), ordinary)
  assert.deepEqual(open([{ question: schedulePrecedenceQuestion, state: "reopened", needsReview: false }]),
    [...ordinary, schedulePrecedenceQuestion])
  assert.deepEqual(open([{ question: schedulePrecedenceQuestion, state: "answered", needsReview: true }]),
    [...ordinary, schedulePrecedenceQuestion])
})
