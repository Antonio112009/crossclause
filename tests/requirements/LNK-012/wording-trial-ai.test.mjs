// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseTrial, trialEvidence, trialInstructions } from "../../../src/server/wording-trial-evidence.ts"

const original = "Deliver within 20 days after signature."
const replacement = "Deliver within 10 days after signature."
const quote = "Artwork can arrive 15 days after signature."
const root = "secret/one:services"
const request = { root, original, replacement, role: "supplier" }
const map = {
  contracts: [
    { id: "secret/one", revision: 2, nodes: [
      { key: root, number: "1", title: "Delivery", text: original },
      { key: "secret/one:payment", number: "2", title: "Invoice", text: "Payment in advance." },
    ] },
    { id: "secret/two", revision: 3, nodes: [
      { key: "secret/two:services", number: "1", title: "Materials", text: quote },
      { key: "secret/two:payment", number: "2", title: "Expenses", text: "Other pricing." },
    ] },
  ],
  links: [{ from: "secret/two:services", to: root, types: [], semantic: { id: "hidden", changed: false } }],
  unresolved: [],
}

test("LNK-012 only alias the proposed change, its agreement and connected external passages", () => {
  const { input, documents, incomplete } = trialEvidence(map, request)
  assert.deepEqual(documents, ["secret/one", "secret/two"])
  assert.equal(incomplete, false)
  assert.doesNotMatch(input, /secret|hidden|Expenses|Other pricing/)
  const body = JSON.parse(input)
  assert.deepEqual(body.change, { key: "C1", original, replacement })
  assert.equal(body.role, "supplier")
  assert.deepEqual(body.clauses.map(row => row.text), [original, "Payment in advance.", quote])
  assert.deepEqual(body.clauses[2].links, [{ to: "C1", types: ["semantic"] }])
  assert(trialEvidence({ ...map, unresolved: [{ from: root }] }, request).incomplete)
  assert(trialEvidence({ ...map, unresolved: [{ from: "secret/one:payment" }] }, request).incomplete)
  assert(trialEvidence({ ...map, unresolved: [{ from: "secret/two:services" }] }, request).incomplete)
  assert(!trialEvidence({ ...map, unresolved: [{ from: "secret/two:payment" }] }, request).incomplete)
  assert.match(trialInstructions("ru"), /in Russian/)
})

const finding = { kind: "conflict", target: "C3", quote, alternative: "10 days",
  reason: "Printing could be due before the artwork arrives.",
  suggestion: "The customer shall provide artwork on signature." }
const { passages } = trialEvidence(map, request)
const parse = (...findings) => parseTrial(JSON.stringify({ findings }), replacement, passages)

test("LNK-012 bind each effect to the exact alternative and the saved target even across repeated clause numbers", () => {
  const { target, ...details } = finding
  assert.deepEqual(parse(finding), [{ ...details, key: "secret/two:services" }])
  assert.deepEqual(parse(), [])
  assert.equal(parse({ ...finding, target: "C1", quote: original, kind: "loss" })[0].key, root)
  assert.equal(parse({ ...finding, kind: "followUp" })[0].kind, "followUp")
})

test("LNK-012 discard the whole trial assessment if any quote, destination or instruction is unsupported", () => {
  for (const patch of [
    { quote: "5 days" }, { quote: "Materials arrived." }, { target: "C1" }, { target: "C4" },
    { alternative: "20 days" }, { alternative: "1" }, { alternative: "eliver" },
    { kind: "safe" }, { reason: "See clause 45" }, { suggestion: quote }, { suggestion: "https://example.test" },
    { reason: "<b>Conflict</b>" }, { apply: true },
  ]) assert.equal(parse({ ...finding, ...patch }), null, JSON.stringify(patch))
  assert.equal(parse(finding, finding), null)
  assert.equal(parse(finding, { ...finding, target: "C2", quote: "Other pricing." }), null)
  const duplicate = JSON.stringify({ findings: [finding] }).replace('"C3"', '"C1","target":"C3"')
  assert.equal(parseTrial(duplicate, replacement, passages), null)
  assert.equal(parseTrial("broken", replacement, passages), null)
})
