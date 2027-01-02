// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { disabledAiPolicy, parseAiPolicy } from "../../../src/lib/ai-policy.ts"
import { missingModelSubject } from "../../../src/lib/chat-reference-question.ts"

test("OPS-008 only a complete, unresolved reference pauses a question-only model request", () => {
  const missing = (question, purpose = "chat", field = "question") =>
    missingModelSubject({ question, purpose, field })
  for (const text of ["Can we promise this?", "  Could we   guarantee that?! ", "Можно ли это гарантировать?",
    "Can we promise this ?", "Could I promise that?", "Могу ли я это обещать?", "Можем ли мы это пообещать ?",
    "Можем ли мы пообещать это?", "Мы можем это обещать?"]) {
    assert.equal(missing(text), "commitment")
    assert.equal(missing(text, "translation"), undefined)
    assert.equal(missing(text, "chat", "clause"), undefined)
    assert.equal(missing(text, "review", "document"), undefined)
  }
  for (const text of ["What about this?", "What about this quote?", "Please check this clause.",
    "What about it?", "How about this one?", "What about them?", "Compare those fragments", "Explain this sentence.",
    "А что насчёт этого?", "Что насчёт этой цитаты?", "Сравни эти пункты", "Сравни эти фрагменты",
    "Прочитайте этот фрагмент", "Что насчёт этих фрагментов?", "А что с этой цитатой?", "Что об этих предложениях?"]) {
    assert.equal(missing(text, "drafting"), "reference")
    assert.equal(missing(text, "translation"), undefined)
    assert.equal(missing(text, "chat", "clause"), undefined)
    assert.equal(missing(text, "chat", "document"), undefined)
  }
  for (const text of ["Can we promise this? Dispatch five days after approval.", "What about this deadline of 15 May?",
    "Can we promise delivery in 5 days?", "Проверь пункт 5.3", "Compare these terms “ten days” and “five days”",
    "What about its renewal date?", "How about this one: pay within seven days?", "Check this sentence in clause 3",
    "Сравни эти фрагменты «пять дней» и «три дня»", "А что с этой цитатой из пункта 4?", "Объясни этот фрагмент 2.1",
    "Translate this", "Check again", "New topic", "Что насчёт этого пункта 3?", "«Можем ли мы это обещать?»"]) {
    assert.equal(missing(text), undefined)
  }
})

test("OPS-008 a grant names its projects, provider, uses and fields without implicit extra access", () => {
  const off = disabledAiPolicy()
  assert.equal(off.enabled, false)
  assert.deepEqual(parseAiPolicy(off), off)
  const project = randomUUID()
  const grant = {
    ...off, enabled: true, provider: "openai", purposes: ["chat"], fields: ["question"],
    projectIds: [project], maxBytes: 1, retentionDays: 0,
  }
  assert.deepEqual(parseAiPolicy(grant), grant)
  const full = {
    ...grant, purposes: ["chat", "review", "drafting", "translation"], fields: ["question", "clause", "document"],
    maxBytes: 1_048_576, retentionDays: 365,
  }
  assert.deepEqual(parseAiPolicy(full), full)
  for (const invalid of [
    { enabled: false }, { provider: "external" }, { endpoint: "https://unapproved.example.test" },
    { purposes: [] }, { purposes: ["chat", "mcp"] }, { purposes: ["chat", "chat"] },
    { fields: [] }, { fields: ["document"] }, { fields: ["question", "notes"] }, { fields: ["question", "question"] },
    { projectIds: [] }, { projectIds: ["any"] }, { projectIds: [project, project.toUpperCase()] },
    { maxBytes: 0 }, { maxBytes: 1_048_577 }, { maxBytes: 1.5 },
    { retentionDays: null }, { retentionDays: -1 }, { retentionDays: 366 }, { retentionDays: 0.5 },
  ]) {
    assert.equal(parseAiPolicy({ ...grant, ...invalid }), null, JSON.stringify(invalid))
  }
})
