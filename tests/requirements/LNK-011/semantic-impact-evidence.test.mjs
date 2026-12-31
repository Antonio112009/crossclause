// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseSemanticImpact, semanticImpactInstructions, semanticImpactPayload } from "../../../src/server/semantic-impact-evidence.ts"

const clause = (key, number, text, candidate, projectId = "private-project") => ({
  key, number, text, candidate, projectId, contractId: "private-contract", revision: 4, contract: "Private name",
  title: "Timing", clause: "private-" + key, href: "/private/" + key, notes: "private notes",
})
const passages = [
  clause("C1", "1", "Deliver the brochure within 20 days of signature.", false),
  clause("C2", "2", "The customer may provide artwork up to 15 days after signature.", true),
  clause("C3", "3", "Delivery is subject to the exception in clause 1.", false),
  clause("C4", "1", "The buyer sets aside £12,000.50 to cover printing.", true, "private-other"),
  clause("C5", "2", "Print within 3 days of receiving the brochure.", false, "private-other"),
]
const changes = [
  { id: "E1", key: "C1", original: "20 days", replacement: "10 days", reason: "private rationale" },
  { id: "E2", key: "C5", original: "3 days", replacement: "1 day", expectedEffect: "private note" },
]
const data = { changes, passages, digest: "private fingerprint" }
const timing = {
  edit: "E1", target: "C2", quote: "artwork up to 15 days after signature",
  reason: "The brochure may require the customer's artwork.",
  effect: "Delivery could now fall due before the artwork arrives.",
  check: 'Check the trigger: does "delivery" include the artwork?',
}
const cost = {
  edit: "E2", target: "C4", quote: "£12,000.50 to cover printing",
  reason: "A faster print run could require a rush fee.",
  effect: "The reserved amount may no longer cover printing.",
  check: "Confirm the price of expedited printing.",
}
const parse = (findings, context = data) => parseSemanticImpact(JSON.stringify({ findings }), context)

test("LNK-011 hidden effects disclose only aliased contract wording and the selected substitutions", () => {
  const body = semanticImpactPayload(data)
  assert.doesNotMatch(body, /private|digest|href|projectId|contractId|reason|expectedEffect|notes/i)
  const input = JSON.parse(body)
  assert.deepEqual(input.changes, [
    { id: "E1", key: "C1", original: "20 days", replacement: "10 days" },
    { id: "E2", key: "C5", original: "3 days", replacement: "1 day" },
  ])
  assert.deepEqual(input.clauses[1], {
    key: "C2", document: "D1", revision: 4, number: "2", heading: "Timing", text: passages[1].text, candidate: true,
  })
  assert.deepEqual(input.clauses.map(c => [c.document, c.candidate]), [
    ["D1", false], ["D1", true], ["D1", false], ["D2", true], ["D2", false],
  ])
  assert.match(semanticImpactInstructions("ru"), /^Identify hidden dependencies.*in Russian/)
  assert.match(semanticImpactInstructions("en-GB"), /in British English/)
})

test("LNK-011 hidden effects bind each hypothesis to a substitution and a verbatim passage without a reference", () => {
  assert.deepEqual(parse([timing, cost]), [timing, cost])
  assert.deepEqual(parse([]), [])
  const russian = { ...timing, effect: "Срок поставки может наступить до получения макета." }
  assert.deepEqual(parse([russian]), [russian])
})

test("LNK-011 rejects edited, recorded, unknown, repeated or ambiguous targets and invented evidence", () => {
  for (const patch of [
    { edit: "E9" }, { edit: ["E1"] }, { target: "C9" }, { target: ["C2"] },
    { target: "C3", quote: passages[2].text }, { target: "C1", quote: passages[0].text },
    { quote: "artwork within 15 days" }, { quote: "5 days after signature" }, { quote: "artwork up to 1" },
    { quote: "work up to 15 days" }, { quote: "provide art" },
    { quote: "15 days", target: "C4" }, { quote: "." }, { quote: null },
  ]) assert.equal(parse([{ ...timing, ...patch }]), null, JSON.stringify(patch))
  for (const quote of ["2,000.50", "12,000", "000.50", "12,000.5"]) assert.equal(parse([{ ...cost, quote }]), null)
  assert.equal(parse([timing, { ...timing, edit: "E2" }]), null)
  assert.equal(parse([timing], { ...data, passages: [...passages, passages[1]] }), null)
  assert.equal(parse([timing], { ...data, changes: [...changes, changes[0]] }), null)
  assert.equal(parse([timing], { ...data, passages: passages.slice(1) }), null)
  const changed = passages.map(item => ({ ...item, candidate: true }))
  assert.equal(parse([{ ...timing, target: "C5", quote: passages[4].text }], { ...data, passages: changed }), null)
  const repeated = passages.map(item => ({ ...item, text: item.text + " " + item.text }))
  assert.equal(parse([timing], { ...data, passages: repeated }), null)
})

test("LNK-011 invalidates the whole response on unsafe text, extra fields or duplicate JSON keys, then accepts a fresh answer", () => {
  for (const patch of [
    { reason: "<i>markup</i>" }, { check: "https://example.test" }, { reason: "Read [this](x)" },
    { effect: "Text\u202e" }, { check: "See clause 999." }, { reason: "См. пункт 45." },
    { reason: "Refer to C1." }, { effect: " " }, { check: 1 }, { reason: "a".repeat(1201) },
    { check: undefined }, { accept: true },
  ]) assert.equal(parse([timing, { ...cost, ...patch }]), null, JSON.stringify(patch))
  for (const quote of ["a".repeat(601), "www.example.test", "<b>unsafe</b>", "hidden\u202dtext"]) {
    const amended = passages.map(item => ({ ...item, text: quote }))
    assert.equal(parse([{ ...timing, quote }], { ...data, passages: amended }), null)
  }
  const body = JSON.stringify({ findings: [timing] })
  for (const raw of [
    "not JSON", "null", "[]", "{}", '{"findings":null}', '{"findings":[],"extra":1}', "x".repeat(65_001),
    body.replace('"findings"', '"findings":[],"findings"'), body.replace('"edit"', '"edit":"E2","edit"'),
  ]) assert.equal(parseSemanticImpact(raw, data), null)
  assert.deepEqual(parse([timing]), [timing])
})
