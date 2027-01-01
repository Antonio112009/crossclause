// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { previewClauseProposalEdits } from "../../../src/lib/contract.ts"
import { reviewWording } from "../../../src/server/contract-review.ts"
import { parsePlaybookRepair } from "../../../src/server/playbook-repair-evidence.ts"

function draft(...texts) {
  const order = texts.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(texts.map((text, i) => [order[i], {
    type: "doc", attrs: { title: "Term " + (i + 1) }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  return { order, clauses }
}

const terms = draft("Invoices are due in 30 days.", "Late fees accrue after 21 days.", "Deposits are due in 5 days.")
const selected = [{ criterion: 2, text: "Pay invoices within 14 days." }, { criterion: 4, text: "Charge late fees after 14 days." }]
const summary = "Align the payment period and the start of late fees."
const first = { clause: "1", criteria: [2], original: "30 days", replacement: "14 days",
  reason: "The invoice period is too long.", expectedEffect: "We receive payment sooner." }
const second = { clause: "2", criteria: [4, 2], original: "21 days", replacement: "14 days",
  reason: "The late fee must follow the payment deadline.", expectedEffect: "Fees accrue sooner." }
const parse = (edits, source = terms, criteria = selected) =>
  parsePlaybookRepair(JSON.stringify({ summary, edits }), source, criteria)

test("AST-004 coordinated playbook edits retain original criterion numbers and leave unrelated terms intact", () => {
  const { edits } = parse([first, second])
  assert.deepEqual(edits.map(edit => edit.criteria), [[2], [4, 2]])
  const projected = previewClauseProposalEdits(terms, edits.map((edit, index) =>
    ({ ...edit, number: index + 1, baseClause: terms.clauses[edit.clause] })))
  assert.equal(projected.status, "ready")
  assert.deepEqual(reviewWording(projected.draft).map(row => row.text),
    ["Invoices are due in 14 days.", "Late fees accrue after 14 days.", "Deposits are due in 5 days."])
  const clarification = { summary: "Which deadline did the parties agree?", edits: [] }
  assert.deepEqual(parsePlaybookRepair(JSON.stringify(clarification), terms, selected), clarification)
})

test("AST-004 rejects forged, ambiguous and incomplete replacements as a whole", () => {
  for (const change of [
    { criteria: [] }, { criteria: [2, 2] }, { criteria: [2] }, { criteria: ["4"] }, { criteria: [4, 3] },
    { paragraph: 1 }, { clause: "3" }, { original: "1 days" }, { original: "fees acc" },
    { replacement: "21 days" }, { replacement: "5 days" }, { replacement: "https://example.test" },
    { reason: "" }, { expectedEffect: "See clause 5." }, { expectedEffect: "The new payment term is 90 days." },
  ]) assert.equal(parse([first, { ...second, ...change }]), null, JSON.stringify(change))
  assert.equal(parse([first]), null)
  assert.equal(parse([first, second, first]), null)
  assert.equal(parse([first, second], draft("30 days or 30 days.", "Fees after 21 days.")), null)
  const duplicateKey = JSON.stringify({ summary, edits: [first, second] }).replace('"criteria"', '"criteria":[3],"criteria"')
  assert.equal(parsePlaybookRepair(duplicateKey, terms, selected), null)
})

test("AST-004 combined substitutions cannot create an unsupported amount across edit boundaries", () => {
  const source = draft("£8 or £9.")
  const criteria = [{ criterion: 2, text: "Agree £1 or £2." }]
  assert.equal(parse([{ ...first, original: "8 or ", replacement: "1" },
    { ...first, original: "£9", replacement: "2" }], source, criteria), null)
})

test("AST-004 private criteria and summaries cannot be copied into shared proposal explanations", () => {
  assert.equal(parse([{ ...first, reason: "PAY invoices within 14 days!" }, second]), null)
  assert.equal(parse([first, { ...second, expectedEffect: "Remember to align the payment period and the start of late fees." }]), null)
  assert.equal(parse([{ ...first, replacement: summary }, second]), null)
  assert(parse([{ ...first, replacement: selected[0].text }, second]))
})
