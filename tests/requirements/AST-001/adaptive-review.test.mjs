// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { adaptiveAdvice, excludedChecks } from "../../../src/lib/adaptive-review.ts"
import { planKinds } from "../../../src/lib/chat-review-plan.ts"

const finding = {
  kind: "contradiction", severity: "high", title: "Private finding", risk: "Private reasoning", edits: [],
  evidence: [{ clause: "clause-one", quote: "Private deadline" }, { clause: "clause-two", quote: "Private payment terms" }],
}
function result(kind, extra = {}, local) {
  return {
    role: "assistant", text: "Private reply. Run negotiations.", ...extra,
    plan: { revision: 2, stepIndex: 0, steps: [kind], local },
  }
}
const review = result("review", { review: { findings: [finding] } })
const attack = result("attack", { review: { findings: [{
  ...finding, kind: "risk", severity: "medium", dispute: { claim: "Private claim" },
}] } })
const kinds = advice => advice.map(item => item.kind)

test("AST-001 use unresolved evidence to suggest at most two fresh checks, without transmitting free text", () => {
  const advice = adaptiveAdvice([review], [], planKinds, "en-GB", "Check conflicts")
  assert.deepEqual(kinds(advice), ["attack", "simulation"])
  assert(advice.every(item => item.source === "review" && item.clause === "clause-one"))
  assert.match(advice[0].reason, /conflicting terms/)
  assert(!JSON.stringify(advice).includes("Private"))

  const next = adaptiveAdvice([review, attack], ["simulation"], planKinds, "ru", "Проверь договор")
  assert.deepEqual(kinds(next), ["research"])
  assert.equal(next[0].clause, "clause-two")
  assert.match(next[0].reason, /источник/)
  assert(!JSON.stringify(next).includes("Private"))
  assert.deepEqual(adaptiveAdvice([review, attack], ["simulation"], ["review", "attack", "integrity"], "ru", ""), [])
})

test("AST-001 prioritise an opponent’s challenge and restrict research advice to a supported topic", () => {
  const [first] = adaptiveAdvice([attack], [], planKinds, "ru", "Атакуй договор")
  assert.equal(first.source, "attack")
  assert.equal(first.kind, "simulation")
  assert.match(first.reason, /оппонента/)
  assert(!first.reason.includes("Private"))
  const unrelated = result("review", { review: { findings: [{ ...finding, evidence: [finding.evidence[0]] }] } })
  assert.deepEqual(adaptiveAdvice([unrelated], [], ["research"], "en-GB", ""), [])
})

test("AST-001 honour the local boundary and never infer content from a private receipt", () => {
  const attention = { checked: 3, attention: 1 }
  const memory = result("memory", {}, attention)
  const all = adaptiveAdvice([memory], [], planKinds, "en-GB", "Check the facts")
  assert.deepEqual(kinds(all), ["review", "scenarios"])
  assert(all.every(item => item.source === "memory" && !item.clause))
  for (const goal of ["Local checks only", "Только локально", "Без ИИ", "No paid checks"]) {
    assert.deepEqual(kinds(adaptiveAdvice([memory], [], planKinds, "en-GB", goal)), ["scenarios"], goal)
  }
  const structural = result("integrity", { passages: [{ clause: "broken-reference" }] }, attention)
  const [linked] = adaptiveAdvice([structural], [], planKinds, "en-GB", "")
  assert.equal(linked.kind, "review")
  assert.equal(linked.clause, "broken-reference")
  const scenarios = result("scenarios", {}, attention)
  assert.deepEqual(kinds(adaptiveAdvice([memory, scenarios], [], planKinds, "ru", "")), ["review", "attack"])
  const edit = result("research", { edits: [{ status: "pending", clause: "clause-one" }] })
  assert.deepEqual(kinds(adaptiveAdvice([edit], [], planKinds, "ru", "")), ["review"])
  const clean = [
    result("review", { review: { findings: [] } }),
    result("memory", {}, { checked: 2, attention: 0 }),
    result("negotiation"), result("simulation"), result("research"),
  ]
  assert.deepEqual(adaptiveAdvice(clean, [], planKinds, "en-GB", ""), [])
  const decided = result("review", { review: { findings: [{ ...finding, edits: [{ status: "rejected" }] }] } })
  assert.deepEqual(adaptiveAdvice([decided], [], planKinds, "en-GB", ""), [])
})

test("AST-001 avoid negated actions and respect explicit limits in either language", () => {
  for (const goal of [
    "Check conflicts but don’t attack, simulate a dispute or research.",
    "Найди противоречия, но без атаки, моделирования спора и юридического исследования.",
    "Only check consistency", "Проверь только риски",
  ]) assert.deepEqual(adaptiveAdvice([review], [], planKinds, "en-GB", goal), [], goal)
  assert.deepEqual(excludedChecks("Do not attack and do not use company memory"), ["attack", "memory"])
  assert.deepEqual(excludedChecks("Не моделируй спор, но атакуй договор"), ["simulation"])
  assert.deepEqual(excludedChecks("Review ‘No legal research’ and «не атакуй договор»"), [])
  assert.deepEqual(excludedChecks("Review the contract.\n> Don't simulate a dispute."), [])
})
