// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { extractionInstructions, extractionPayload, parseSuggestions } from "../../../src/server/memory-proposals.ts"

const company = { id: "private-id", version: 3, clientId: null, kind: "confirmed", text: "We are uninsured.", source: "Board" }
const client = { id: "private-id-2", version: 2, clientId: "directory-id", kind: "hypothetical",
  text: "Клиент может запросить скидку.", source: "Private correspondence" }
const selected = [company, client]
const account = "We now have cover of £15,000. Клиент может запросить скидку."
const insurance = { party: "company", kind: "confirmed", text: "Cover of £15,000 is now in place.",
  quote: "We now have cover of £15,000.", scope: "standing", relation: "conflict", matches: ["M1"],
  reason: 'The earlier account differs: it said "uninsured".' }
const request = { party: "client", kind: "hypothetical", text: client.text, quote: client.text,
  scope: "deal", relation: "duplicate", matches: ["M2"], reason: "Это прежнее предположение." }
const answer = (...suggestions) => JSON.stringify({ suggestions })
const parse = (...items) => parseSuggestions(answer(...items), account, true, selected)

test("AST-003 sends only the account and selected statements with temporary aliases and classifications", () => {
  const payload = JSON.parse(extractionPayload(account, true, selected))
  assert.deepEqual(payload, { message: account, hasClient: true, facts: [
    { ref: "M1", party: "company", kind: company.kind, text: company.text },
    { ref: "M2", party: "client", kind: client.kind, text: client.text },
  ] })
  assert.deepEqual(JSON.parse(extractionPayload(account, false, [])), { message: account, hasClient: false, facts: [] })
  assert.match(extractionInstructions("ru"), /in Russian/)
  assert.match(extractionInstructions("en-GB"), /in British English/)
})

test("AST-003 maps conflicts and tentative duplicates to selected revisions and preserves quotations", () => {
  const expected = [
    { ...insurance, matches: [{ id: company.id, version: company.version }] },
    { ...request, matches: [{ id: client.id, version: client.version }] },
  ]
  assert.deepEqual(parse(insurance, request), expected)
  assert.deepEqual(parse(), [])
  assert.deepEqual(parse({ ...request, relation: "new", matches: [] }), [expected[1]])
  const question = { ...request, kind: "unknown", text: "Возможна ли скидка?", scope: "unclear",
    relation: "clarify", reason: "На какие проекты распространяется скидка?" }
  assert.deepEqual(parse(question), [{ ...question, matches: expected[1].matches }])
  const newFact = { ...insurance, relation: "new", matches: [] }
  assert.deepEqual(parseSuggestions(answer(newFact), account, false, []), [newFact])
})

test("AST-003 rejects mismatched parties, invented references and ungrounded figures in any suggestion", () => {
  assert.equal(parseSuggestions(answer(request), account, false, selected), null)
  assert.equal(parseSuggestions(answer(insurance), account, true, [client, company]), null)
  assert.equal(parse({ ...request, kind: "confirmed" }), null)
  for (const patch of [
    { matches: ["M2"] }, { matches: [] }, { matches: ["M3"] }, { matches: [company.id] }, { matches: ["M1", "M1"] },
    { relation: "new" }, { quote: company.text }, { quote: "We now have cover of £15" }, { quote: "We now have cover..." },
    { text: "Cover of £15,001." }, { party: "other" }, { relation: "replace" }, { kind: "authorised" },
    { scope: "organisation" }, { reason: "See https://invalid.example/" }, { quote: " " }, { text: "<b>Cover</b>" },
    { reason: "Unsafe\u202e" }, { text: "x".repeat(401) }, { targets: [] }, { source: "Not supplied" },
  ]) assert.equal(parse(request, { ...insurance, ...patch }), null)
  assert.equal(parseSuggestions(answer({ ...insurance, quote: "insured", text: "We are insured." }),
    company.text, true, selected), null)
})

test("AST-003 rejects duplicate entries, duplicate JSON keys and surplus operations without partial acceptance", () => {
  assert.equal(parse(insurance, { ...insurance, text: insurance.text.toUpperCase() }), null)
  const many = Array.from({ length: 9 }, (_, i) => ({ ...insurance, text: insurance.text + String.fromCharCode(65 + i) }))
  assert.equal(parse(...many), null)
  for (const invalid of [null, "", "[]", "{}", answer(insurance) + " extra", '{"suggestions":[],"suggestions":[]}',
    answer(insurance).replace('{"party"', '{"party":"client","party"'),
    answer(insurance).replace('{"party"', '{"p\\u0061rty":"client","party"'),
    JSON.stringify({ suggestions: [insurance], action: "remember" }), " ".repeat(65000) + answer()]) {
    assert.equal(parseSuggestions(invalid, account, true, selected), null)
  }
})
