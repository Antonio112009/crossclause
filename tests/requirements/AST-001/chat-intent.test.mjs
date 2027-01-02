// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { suggestedChatActions as suggest } from "../../../src/lib/chat-intent.ts"
import { asksForWording } from "../../../src/lib/chat-wording.ts"
import english from "../../../src/i18n/messages/en-GB.json" with { type: "json" }
import russian from "../../../src/i18n/messages/ru.json" with { type: "json" }

test("AST-001 open the wording picker only for standalone local requests", () => {
  for (const text of ["Where else did we agree this?", "Где ещё это упоминается?", "Где еще мы так договорились"]) {
    assert(asksForWording(text))
    assert.deepEqual(suggest(text), ["search"])
  }
  for (const text of ['"Where else did we agree this?"', "Do not search other contracts.", "Где ещё это упоминается? А почему?", "Where else?"]) {
    assert(!asksForWording(text))
  }
})

test("AST-001 recognise the names of editor tools in either language", () => {
  for (const m of [english, russian]) {
    const labels = {
      repair: m.agentTask.title, attack: m.contractAttack.action, simulation: m.simulation.title, review: m.agreementReview.action,
      edit: m.modelChat.agent, memory: m.smartMemory.open, sources: m.chatSources.title, research: m.legalResearch.action,
    }
    for (const key of ["overview", "map", "compare", "checks", "questions", "tests", "scenarios", "experience", "preview",
      "negotiation", "deal", "changes", "notes", "proposals", "search", "rationale"]) labels[key] = m.editorActions[key]
    for (const key of ["facts", "rules"]) labels[key] = m.documentChat[key].title
    for (const [id, name] of Object.entries(labels)) assert.deepEqual(suggest(name), [id], name)
    for (const key of ["showChecks", "showLinks", "quoteClause"]) assert.deepEqual(suggest(m.documentChat[key]), [])
  }
})

test("AST-001 suggest looking up local records separately from saving new facts", () => {
  assert.deepEqual(suggest("Show my facts and open company rules"), ["facts", "rules"])
  assert.deepEqual(suggest("Покажи правила компании и открой мои факты"), ["rules", "facts"])
  assert.deepEqual(suggest("Find saved facts", new Set(["memory"])), [])
  assert.deepEqual(suggest("Save these facts"), ["memory"])
  assert.deepEqual(suggest("Не открывай правила компании"), [])
  assert.deepEqual(suggest("Don't show my facts"), [])
  assert.deepEqual(suggest("«Покажи мои факты»"), [])
  assert.deepEqual(suggest("The company rules apply"), [])
})

test("AST-001 recognise explicit English and Russian requests for editor tools", () => {
  for (const [intent, en, ru] of [
    ["research", "Find UK case law on payment", "Проверь пункт 5.3 по британскому праву"],
    ["repair", "Fix conflicting payment deadlines", "Устрани противоречия в договоре"],
    ["review", "Review the entire agreement", "Найди противоречия между пунктами"],
    ["attack", "How could they challenge us?", "Где слабые места договора?"],
    ["simulation", "Simulate a dispute about delivery", "Смоделируй спор с клиентом"],
    ["edit", "Can you rewrite clause 4.1?", "Предложи правки к пункту 2"],
    ["memory", "Remember this client fact", "Запомни условия работы с клиентом"],
    ["map", "Which clauses are linked?", "Покажи карту связей"],
    ["checks", "Check for broken references", "Проверь целостность договора"],
    ["questions", "What questions are open?", "Покажи открытые вопросы"],
    ["sources", "Show saved sources", "Открой источники"],
    ["tests", "Run the contract tests", "Запусти тесты договора"],
    ["scenarios", "What if we delete this?", "А что, если клиент не заплатит?"],
    ["negotiation", "Review the customer's changes", "Проверь правки клиента"],
    ["deal", "Check against the agreed terms", "Сверь договор с коммерческим предложением"],
    ["changes", "What changed since last time?", "Кто изменил пункт 4?"],
    ["compare", "Compare alternative wording", "Сравни варианты этого пункта"],
    ["preview", "Open client preview", "Покажи предпросмотр"],
    ["overview", "Show a summary", "Обзор договора"],
    ["search", "Where else did we agree this?", "Где ещё это упоминается?"],
    ["notes", "Show notes", "Покажи комментарии"],
    ["proposals", "Show pending proposals", "Открой предложения к пункту"],
    ["experience", "Show past incidents", "Опыт компании"],
    ["rationale", "Show the rationale", "Покажи обоснования"],
  ]) {
    assert.deepEqual(suggest(en), [intent], en)
    assert.deepEqual(suggest(ru), [intent], ru)
  }
})

test("AST-001 keep request order and filter unavailable actions before deduplicating and limiting suggestions", () => {
  assert.deepEqual(suggest("Challenge this clause and model a dispute"), ["attack", "simulation"])
  assert.deepEqual(suggest("АТАКУЙ договор, а потом смоделируй спор"), ["attack", "simulation"])
  const message = "Attack my contract. Review agreement. Show the risks. Open link map. Run tests. Show notes."
  assert.deepEqual(suggest(message), ["attack", "review", "map"])
  assert.deepEqual(suggest(message, new Set(["map", "tests", "notes"])), ["map", "tests", "notes"])
  assert.deepEqual(suggest(message, new Set()), [])
  assert.deepEqual(suggest(message, new Set(["review"])), ["review"])
})

test("AST-001 ignore quoted, negated and unrelated wording while preserving direct local chat prompts", () => {
  for (const text of [
    "", "Payment is due after acceptance", "Who is the supplier?", "What is the contract value?",
    "The client must review the contract", "Клиент обязан проверить договор", "Maple Legal Ltd",
    "Не исправляй противоречия", "Do not resolve conflicts", "«Исправь противоречия»",
    "Don't attack my contract and simulate a dispute", "Do not simulate a dispute", "Не переписывай документ",
    "Не запускай проверки и не переписывай документ", "Don’t review the contract",
    "«Атакуй договор»", "They said “review the agreement and rewrite clause 2”", '"Find risks',
    "> Find the risks", "`Attack my contract`", "```\nНайди риски\n```",
  ]) assert.deepEqual(suggest(text), [], text)
  assert.deepEqual(suggest("Не переписывай договор, но покажи карту связей"), ["map"])
  assert.deepEqual(suggest("Rewrite “Simulate a dispute”"), ["edit"])
})
