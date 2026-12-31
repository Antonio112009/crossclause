// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { reviewPriorities } from "../../../src/lib/chat-review-plan.ts"
import { suggestReviewSteps as suggest } from "../../../src/lib/review-planner.ts"
import { parsePlannerSteps as parse, runReviewPlanner } from "../../../src/server/review-planner.ts"

test("AST-001 suggest broad reviews in either language without requiring a provider", () => {
  for (const text of ["Please check the whole contract.", "Review the agreement", "Проверь весь договор", "Проверь документ целиком"]) {
    assert.deepEqual(suggest(text, false), ["integrity", "scenarios"], text)
    assert.deepEqual(suggest(text, true), ["integrity", "scenarios", "review"], text)
  }
})

test("AST-001 respect explicit order and access across all four available checks", () => {
  for (const text of ["Review the agreement and attack my contract", "Check consistency and challenge the agreement",
    "Найди противоречия и атакуй договор", "Проверь согласованность и найди слабые места"]) {
    assert.deepEqual(suggest(text, true), ["review", "attack"], text)
    assert.deepEqual(suggest(text, false), [], text)
  }
  const goal = "Challenge our terms. Check the structure and run scenarios. Attack my contract. Find risks."
  assert.deepEqual(suggest(goal, true), ["attack", "integrity", "scenarios", "review"])
  assert.deepEqual(suggest(goal, false), ["integrity", "scenarios"])
  assert.deepEqual(suggest("Проверь структуру, а потом запусти сценарии", false), ["integrity", "scenarios"])
  assert.deepEqual(suggest("What if we miss a payment?", false), ["scenarios"])
})

test("AST-001 do not add checks from quoted, negated, unsupported or unrelated requests", () => {
  for (const text of ["", "   ", "Review the client's changes", "Show this clause", "Simulate a dispute",
    "The parties agree to review the agreement", "Не атакуй договор", "Don’t review the agreement and attack it",
    "«Проверь весь договор»", "> Attack my contract", '"Review the agreement"', "`Найди риски`"]) {
    assert.deepEqual(suggest(text, true), [], text)
  }
  assert.deepEqual(suggest("Review the agreement but don't run scenarios", true), ["review"])
  assert.deepEqual(suggest("Не проверяй договор, но запусти сценарии", true), ["scenarios"])
})

test("AST-001 combine specialist requests in order and refuse unavailable or excluded steps", () => {
  const extra = ["research", "simulation", "memory", "negotiation"]
  for (const goal of [
    "Use our company memory, find laws on payment, simulate a dispute and prepare a counteroffer. Check consistency.",
    "Учти факты о компании, найди законы об оплате, смоделируй спор и подготовь ответ клиенту. Проверь противоречия.",
  ]) {
    assert.deepEqual(suggest(goal, true, extra), ["memory", "research", "simulation", "negotiation", "review"])
    assert.deepEqual(suggest(goal, false, ["memory"]), ["memory"])
  }
  assert.deepEqual(suggest("Не используй память. Не смоделируй спор. «Проверь правки клиента»", true, extra), [])
  assert.deepEqual(suggest("Подключи юридические исследования, память компании, симуляцию споров и переговоры",
    true, extra), ["research", "memory", "simulation", "negotiation"])
  const answer = JSON.stringify({ steps: extra.map(kind => ({ kind, reason: "Check this." })) })
  assert.deepEqual(parse(answer, extra).map(item => item.kind), extra)
  assert.equal(parse(answer, extra.slice(1)), null)
})

const step = { kind: "integrity", reason: "Check the structure." }
const valid = JSON.stringify({ steps: [step] })

test("AST-001 allow only distinct review checks with short reasons, keeping model order", () => {
  const steps = [step, { kind: "attack", reason: 'Assess the term "supplier: payment".' },
    { kind: "review", reason: "Проверить договор на противоречия." }, { kind: "scenarios", reason: "Check past risks." }]
  assert.deepEqual(parse(JSON.stringify({ steps })), steps)
  assert.equal(parse(JSON.stringify({ steps: [...steps, step] })), null)
  assert.equal(parse(JSON.stringify({ steps: [step, step] })), null)
})

test("AST-001 combine identical risks across checks while preserving distinct evidence and decisions", () => {
  const evidence = [{ revision: 2, clause: "invoice", quote: "14 days" }, { revision: 2, clause: "terms", quote: "30 days" }]
  const finding = { kind: "risk", title: "Payment", severity: "medium", risk: "Delay", question: "When?", evidence, edits: [] }
  const other = { ...finding, severity: "high", evidence: evidence.toReversed(), edits: [{ status: "pending" }] }
  const review = { review: { findings: [finding, { ...finding, risk: "Interest" }] } }
  const attack = { review: { findings: [other, { ...finding, evidence: [evidence[0]] }] } }
  const group = [review, attack]
  const { decisions, count } = reviewPriorities(group)
  assert.equal(count, 3)
  assert.equal(decisions.length, 3)
  assert.equal(decisions[0].finding, other)
  assert.deepEqual(decisions[0].sources, [attack, review])
  other.edits[0].status = "accepted"
  assert.equal(reviewPriorities(group).decisions[0].finding, finding)
  finding.edits = [{ status: "rejected" }]
  assert.equal(reviewPriorities(group).decisions.length, 2)
})

test("AST-001 discard the entire planner answer for malformed JSON or untrusted tool arguments", () => {
  for (const text of ["", "null", "some prose " + valid, valid + valid, "[]", '{"steps":[]}', '{"steps":{}}',
    '{"steps":[],' + valid.slice(1), valid.replace('"kind"', '"k\\u0069nd":"delete","kind"'),
    JSON.stringify({ steps: [step], execute: true })]) assert.equal(parse(text), null, text)
  for (const invalid of [null, { kind: "review" }, { ...step, kind: "research" }, { ...step, kind: "__proto__" },
    { ...step, kind: "review", route: "other" }, { ...step, kind: "review", execute: true },
    ...["", " ", 1, {}, "...", "x".repeat(301), "<i>test</i>", "See https://example.org",
      "Test\u202e", "Broken\ud800", "line\nline"].map(reason => ({ kind: "review", reason }))]) {
    assert.equal(parse(JSON.stringify({ steps: [step, invalid] })), null)
  }
})

test("AST-001 reject malformed planner input before any database or provider access", async () => {
  const request = { conversation: "0b6e458d-e2d8-4985-8b41-4d9cef169b65", revision: 1, goal: "Check risks",
    locale: "en-GB", route: "test", depth: "auto" }
  for (const invalid of [{ locale: "es" }, { conversation: "other" }, { document: "extra" }, { goal: "x".repeat(6001) },
    { goal: "<p>goal</p>" }, { goal: null }]) {
    assert.deepEqual(await runReviewPlanner(null, {}, "secret", { ...request, ...invalid }), { status: "invalid" })
  }
  assert.deepEqual(await runReviewPlanner(null, {}, "secret", { ...request, goal: "   " }), { status: "empty" })
})
