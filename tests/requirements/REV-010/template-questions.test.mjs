// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { createTranslator } from "next-intl"
import english from "../../../src/i18n/messages/en-GB.json" with { type: "json" }
import russian from "../../../src/i18n/messages/ru.json" with { type: "json" }
import { draftingBriefFields } from "../../../src/lib/drafting-brief.ts"
import { draftingQuestionCopy, savedDraftingQuestions } from "../../../src/lib/drafting-questions.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-010 each required input has one material question with stable identity in both languages", () => {
  const fields = draftingBriefFields.map(field => field.name)
  const source = { starterId: null, starterVersion: null, requiredTemplateFields: fields }
  const prompts = draftingBrief => savedDraftingQuestions({ ...source, draftingBrief }).filter(item => item.projectTemplateField)
  const questions = prompts({})
  assert.deepEqual(questions.map(q => q.projectTemplateField), fields)
  assert.equal(new Set(questions.map(q => q.id)).size, fields.length)
  assert(questions.every(q => q.material && /^[a-z0-9-]{1,81}$/.test(q.id)))
  for (const [locale, messages] of [["en-GB", english], ["ru", russian]]) {
    const translate = createTranslator({ locale, messages, namespace: "draftingDecisions", onError(error) { throw error } })
    for (const question of questions) {
      assert.match(draftingQuestionCopy(question, "text", translate), /\?$/)
      assert(draftingQuestionCopy(question, "reason", translate))
    }
  }
  const completed = Object.fromEntries(fields.map(name => [name, name === "paymentTiming" ? "other" : "Agreed"]))
  assert.deepEqual(prompts(completed), [])
  for (const field of ["paymentBasis", "paymentCurrency"]) {
    const open = { ...completed, [field]: undefined }
    const remaining = savedDraftingQuestions({ ...source, draftingBrief: open })
    assert.deepEqual(remaining.filter(q => q.paymentPreparation || q.projectTemplateField), questions.filter(q => q.projectTemplateField === field))
    assert.deepEqual(prompts({ ...open, notApplicable: [field] }), [])
  }
})

test("REV-010 required template inputs guide drafting and stay private in saved reviews", () =>
  runBrowserFixture("tests/requirements/REV-010/template-questions-browser.mjs"))
