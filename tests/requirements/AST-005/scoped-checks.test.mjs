// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { localClauseAnswer, localQuoteAnswer } from "../../../src/server/local-quote-answer.ts"
import { commitmentClarification, localStructuralAnswer } from "../../../src/server/local-structural-answer.ts"

function contract(count) {
  const order = Array.from({ length: count }, () => "clause-" + randomUUID())
  const clauses = Object.fromEntries(order.map((id, i) => [id, {
    type: "doc", attrs: { title: "Term " + (i + 1) }, content: [{ type: "paragraph" }],
  }]))
  return { order, clauses }
}

test("AST-005 scope counts and evidence before limiting findings, including the other side of a typed duplicate", () => {
  const draft = contract(13)
  const [first, second] = draft.order
  draft.clauses[first].attrs.title = "Clause 2. Unrelated heading"
  draft.clauses[second].content[0].content = [{ type: "text", text: "Supply the artwork." }]
  const ask = text => localStructuralAnswer(draft, 8, text, first)
  const duplicate = ask("Check the integrity of clause 2.")
  assert.match(duplicate.answer, /Clause 2 · Structural check · 1/)
  assert.match(duplicate.answer, /2\. Term 2 · Repeated clause number 2/)
  assert.doesNotMatch(duplicate.answer, /Unrelated|Empty/)
  assert.deepEqual(duplicate.passages, [{ revision: 8, clause: second, label: "2. Term 2" }])
  assert.match(ask("Check clauses 2 and 1").answer, /Structural check · 2/)
  const late = ask("Проверь пункты 13, 12 и 13")
  assert.match(late.answer, /Пункты 13, 12 · Структурная проверка · 2/)
  assert.match(late.answer, /13\. Term 13 · Пустой пункт/)
  assert(late.answer.indexOf("Term 13") < late.answer.indexOf("Term 12"))
  assert.deepEqual(late.passages.map(p => p.clause), draft.order.slice(-2).reverse())
  const full = ask("Show the integrity checks")
  assert.match(full.answer, /Saved revision integrity check · 13/)
  assert.match(full.answer, /Showing the first eight/)
  assert.doesNotMatch(full.answer, /Term 13/)
})

test("AST-005 and AST-006 comparisons check nested numbers against the exact included sources", () => {
  const draft = contract(3)
  const [one, nested, two] = draft.order
  draft.clauses[nested].attrs.parent = one
  const ask = text => localClauseAnswer(draft, 5, text, [two, nested])
  for (const text of ["Does clause 1.1 match clause 2?", "Are clauses 1.1 and 2 identical?", "Сравни § 1.1 с пунктом 2"]) {
    const reply = ask(text)
    assert.match(reply.answer, /identical|совпадает/)
    assert.deepEqual(reply.passages.map(p => p.clause), [two, nested])
  }
  for (const text of ["Compare clauses 1.1 and 2a", "Compare clause 2 with clause 1", "Пункты 1 и 2 одинаковы?"]) {
    assert.match(ask(text).answer, /clause numbers|номера пунктов/)
  }
})

test("AST-005 incomplete requests never fall back to a pin or a whole revision", () => {
  const draft = contract(10)
  for (const text of ["Check clause 2a", "Check clause 1.3.2", "Check clauses 1, 11", "Check clause 2-3",
    "Проверь пункт 1..2", "Check clause " + "1".repeat(5000), "Check clauses 1,2,3,4,5,6,7,8,9"]) {
    const result = localStructuralAnswer(draft, 2, text, draft.order[0])
    assert.deepEqual(result.passages, [])
    assert.doesNotMatch(result.answer, /Term|Empty|Структурная проверка/)
    assert(result.answer.length < 4000)
  }
  for (const text of ["Check this clause", "Проверь этот пункт", "Check these clauses"]) {
    assert.deepEqual(localStructuralAnswer(draft, 2, text).passages, [])
  }
  assert.equal(localStructuralAnswer(draft, 2, "Do not check clause 1"), undefined)
  assert.match(commitmentClarification("Можем ли мы это пообещать?", []).answer, /Какое обязательство/)
})

test("AST-005 keep the validated sources on clarification and never turn a quote into a parent check", () => {
  const draft = contract(3)
  const ids = draft.order.slice(1)
  const ask = text => localClauseAnswer(draft, 2, text, ids)
  const conflict = ask("Check clause 1")
  assert.deepEqual(conflict.passages.map(p => [p.clause, p.selection]), ids.map(id => [id, true]))
  assert.doesNotMatch(conflict.answer, /Term|Empty/)
  assert.deepEqual(ask("Can we promise this?").passages, conflict.passages)
  assert.deepEqual(ask("Check clauses 3 and 2").passages, conflict.passages)
  for (const question of ["Check this clause", "Проверь этот пункт"]) {
    const uncertain = ask(question)
    assert.deepEqual(uncertain.passages, conflict.passages)
    assert.doesNotMatch(uncertain.answer, /Term|Empty|Структурная проверка/)
  }
  assert.match(ask("Check whether these clauses match").answer, /wording is identical/)
  assert.match(ask("Show the integrity checks").answer, /Remove the attached clauses/)
  assert.match(ask("Проверь эти пункты").answer, /Структурная проверка · 2/)
  draft.clauses[ids[0]].content[0].content = [{ type: "text", text: "Five days. [[Private]]" }]
  const range = { clause: ids[0], from: 1, to: 10 }
  for (const text of ["Check this clause", "Can we promise this?"]) {
    const result = localQuoteAnswer(draft, 2, text, [range])
    assert.deepEqual(result.passages[0].range, { from: 1, to: 10 })
    assert.doesNotMatch(result.answer, /Structural check|Private|Term 1|Empty/)
  }
})
