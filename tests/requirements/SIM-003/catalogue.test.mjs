// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { scenarioCatalogue, searchScenarios } from "../../../src/lib/scenario-catalogue.ts"
import { initialScenarios, compareScenarios } from "../../../src/lib/scenario-regression.ts"
import { scenarioIds, scenarioVersion } from "../../../src/lib/scenarios.ts"

test("SIM-003 both parties have questions and distinct safeguards for each versioned starter in both languages", () => {
  assert.equal(scenarioVersion, 1)
  for (const locale of ["en-GB", "ru"]) {
    const supplier = scenarioCatalogue(locale, "supplier")
    const client = scenarioCatalogue(locale, "client")
    assert.equal(new Set(supplier.map(row => row.title)).size, 10)
    assert.deepEqual(client.map(row => row.id), scenarioIds)
    supplier.forEach((item, index) => {
      assert(item.question.endsWith("?") && item.risk && item.expected)
      assert.equal(client[index].question, item.question)
      assert.notEqual(item.expected, client[index].expected)
      assert.notEqual(item.risk, client[index].risk)
    })
  }
  assert.deepEqual(searchScenarios("ru", "supplier", "СРОК оплаты").map(item => item.id), ["unpaid"])
  assert.deepEqual(searchScenarios("en-GB", "client", '"explicit right to the code"').map(item => item.id), ["source"])
  assert.deepEqual(searchScenarios("en-GB", "client", '"code to the right"'), [])
})

test("SIM-003 exclude inapplicable and unselected cases and keep a tentative change until the editor confirms the facts", () => {
  const snapshot = (revision, verb) => ({ revision, draft: { order: ["services"], clauses: {
    services: { type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "The Client " + verb + " use the work before payment." },
    ] }] },
  } } })
  const options = initialScenarios(2)
  assert.equal(options.automatic, false)
  assert.equal(initialScenarios(1, "Client").role, "client")
  const compare = () => compareScenarios(snapshot(1, "must not"), snapshot(2, "may"), options).findings
  assert.equal(compare().length, 10)
  options.selected = ["unpaid", "silence", "pricing"]
  options.answers.pricing = "no"
  options.answers.silence = "yes"
  const result = compare()
  assert.deepEqual(result.map(row => [row.id, row.change]), [["silence", "remaining"], ["unpaid", "unverified"]])
  assert.equal(result[1].tentative, "new")
  options.answers.unpaid = "yes"
  assert.equal(compare()[1].change, "new")
  options.selected = ["pricing"]
  assert.deepEqual(compare(), [])
})
