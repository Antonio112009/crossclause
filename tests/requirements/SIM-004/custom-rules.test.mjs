// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseCustomScenario, parseGeneratedScenario, validDescription } from "../../../src/lib/custom-scenario.ts"
import { checkSuggestedWording, prepareExperience } from "../../../src/lib/experience-rules.ts"

const input = "The customer disputed that the provider had returned the archive."
const scenario = {
  title: "Evidence of return",
  event: "A supplier hands back records.",
  risk: "There may be a dispute about receipt.",
  wording: "Data handback needs a signed receipt. A transfer log must accompany data handback.",
  triggers: ["data handback", "file return"],
  criteria: [
    { question: "How is receipt acknowledged?", phrases: ["signed receipt", "written confirmation"] },
    { question: "What evidence is retained?", phrases: ["transfer log"] },
  ],
}
const rule = { topic: "custom", custom: scenario, safeguards: ["first", "second"], scope: "all" }
const evaluate = (text, spec = rule) => prepareExperience({
  order: ["services"], clauses: { services: { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text }] },
  ] } },
})(spec)

test("SIM-004 anonymous descriptions and generated scenarios exclude injected fields, private copies and unsafe patterns", () => {
  assert(validDescription(input))
  assert(validDescription("Клиент оспорил факт возврата архива."))
  for (const value of ["", "a@example.test", "Phone +４４", "Inbox\u200baddress", "Example Ltd", "Visit example.test", "Budget £"]) {
    assert(!validDescription(value), value)
  }
  const answer = JSON.stringify(scenario)
  assert.deepEqual(parseGeneratedScenario(answer, input), scenario)
  assert.equal(parseGeneratedScenario(answer.replace("{", '{"title":"Ignored",'), input), null)
  assert.equal(parseGeneratedScenario("Invalid", input), null)
  for (const change of [
    { description: input }, { event: input }, { risk: "What if the customer disputed that the provider delivered?" },
    { title: "A contact@example.test" }, { wording: "Click https://example.test" }, { triggers: ["(a+)+"] },
    { event: "<b>Risk</b>" }, { triggers: ["file-return", "File return"] }, { criteria: [] },
    { criteria: [{ question: "What?", phrases: ["handback"] }] },
    { criteria: [{ question: "What?", phrases: ["no receipt"] }] },
    { criteria: [...scenario.criteria, scenario.criteria[0]] },
    { criteria: [{ ...scenario.criteria[0], source: "private" }] },
  ]) assert.equal(parseGeneratedScenario(JSON.stringify({ ...scenario, ...change }), input), null)
  assert.equal(parseCustomScenario({ ...scenario, triggers: ["one", "two", "three", "four"] }), null)
})

test("SIM-004 custom checks match literal whole phrases within sentences and flag competing or qualified terms", () => {
  assert.equal(checkSuggestedWording(rule).status, "matched")
  assert.equal(checkSuggestedWording({ ...rule, custom: { ...scenario, wording: "Return the goods." } }).status, "missing")
  assert.equal(evaluate("FILE-RETURN requires WRITTEN confirmation and a transfer log.").status, "matched")
  assert.deepEqual(evaluate("Data handback requires signed receipts and a transfer logger.").missing, rule.safeguards)
  assert.deepEqual(evaluate("Data handback needs a transfer log. A signed receipt is needed elsewhere.").missing, ["first"])
  assert.equal(evaluate("Other work needs a signed receipt.", { ...rule, scope: "relevant" }).status, "outside")
  assert.equal(evaluate("Other work needs a signed receipt.").status, "missing")
  for (const text of ["Data handback requires no signed receipt.", "Data handback may have a transfer log.",
    "File return is possible without written confirmation."]) {
    const outcome = evaluate(scenario.wording + " " + text)
    assert.equal(outcome.status, "conflict")
    assert.deepEqual(outcome.clauses, [{ id: "services", label: "1" }])
  }
})
