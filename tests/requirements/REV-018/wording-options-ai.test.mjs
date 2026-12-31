// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { optionInstructions, parseOptions, validOptions } from "../../../src/server/wording-options-evidence.ts"
import { trialEvidence } from "../../../src/server/wording-trial-evidence.ts"

const original = "Deliver within 20 days after signature."
const alternatives = [10, 18, 25].map(days => original.replace("20", String(days)))
const artwork = "The customer may supply artwork within 15 days after signature."
const root = "private/main:services"
const request = { root, original, alternatives, role: "customer" }
const map = {
  contracts: [
    { id: "private/main", revision: 1, nodes: [{ key: root, title: "Delivery", number: "1", text: original }] },
    { id: "private/schedule", revision: 3, nodes: [
      { key: "private/schedule:services", title: "Artwork", number: "1", text: artwork },
      { key: "private/schedule:payment", title: "Price", number: "2", text: "Other payment details." },
    ] },
  ],
  links: [{ from: "private/schedule:services", to: root, types: ["obligation"] }], unresolved: [],
}
const { input, passages } = trialEvidence(map, request)
const finding = { target: "C2", kind: "conflict", alternative: "10 days", quote: artwork,
  reason: "Artwork could arrive too late for delivery.", suggestion: "The customer shall provide artwork on signature." }
const rows = alternatives.map((text, index) => ({
  id: "ABC"[index], original: "20 days", alternative: text,
  supplier: { level: index < 2 ? "weaker" : "stronger", reason: "The time to perform changes." },
  customer: { level: index === 0 ? "mixed" : "uncertain", reason: "Performance depends on our artwork." },
  findings: index ? [] : [finding],
}))
const read = options => parseOptions(JSON.stringify({ options }), request, passages)

test("REV-018 price only two or three distinct changes, anchored to one original", () => {
  assert(validOptions(original, alternatives))
  assert(validOptions(original, alternatives.slice(0, 2)))
  for (const invalid of [null, [], alternatives[0], [alternatives[0]], [...alternatives, "Another version."],
    [original, alternatives[0]], [alternatives[0], " "], [alternatives[0], alternatives[0].replace(" ", "  ")],
    [alternatives[0], "x".repeat(16_001)], [alternatives[1], 22], [alternatives[2], "<i>Now</i>"]]) {
    assert.equal(validOptions(original, invalid), false)
  }
  assert.deepEqual(JSON.parse(input).change, {
    key: "C1", original, alternatives: alternatives.map((text, index) => ({ id: "ABC"[index], text })),
  })
  assert.doesNotMatch(input, /private|Other payment details/)
  assert.equal(JSON.parse(input).clauses.length, 2)
  assert.match(optionInstructions("ru"), /in Russian/)
})

test("REV-018 attribute both sides and the other agreement's amendment to the correct option", () => {
  const result = read(rows)
  assert.deepEqual(result.map(option => option.supplier.level), ["weaker", "weaker", "stronger"])
  assert.deepEqual(result.map(option => option.customer.level), ["mixed", "uncertain", "uncertain"])
  assert.deepEqual(result.map(option => option.alternative), alternatives)
  assert.equal(result[0].findings[0].key, "private/schedule:services")
  assert.equal(result[0].findings[0].suggestion, finding.suggestion)
  assert.deepEqual(result[1].findings, [])
})

test("REV-018 withhold every option if one assessment is incomplete, unsafe or cites the wrong change", () => {
  const [first, second, third] = rows
  for (const invalid of [[], [first, second], rows.toReversed(), [first, first, third]]) assert.equal(read(invalid), null)
  for (const patch of [
    { id: "Z" }, { extra: true }, { supplier: null }, { customer: { level: "100%", reason: "Guaranteed." } },
    { customer: { level: "unchanged", reason: "https://example.test" } }, { original: "10 days" },
    { alternative: "18 days" }, { alternative: "after signature" }, { alternative: "1" },
    { findings: null }, { findings: [finding, finding] },
    ...[{ target: "C1", quote: original }, { target: "C3" }, { quote: "5 days" }, { alternative: "18 days" },
      { alternative: "after signature" }, { suggestion: "<b>unsafe</b>" }].map(change => ({ findings: [{ ...finding, ...change }] })),
  ]) assert.equal(read([{ ...first, ...patch }, second, third]), null, JSON.stringify(patch))
  const duplicate = JSON.stringify({ options: rows }).replace('"level":', '"level":"unchanged","level":')
  assert.equal(parseOptions(duplicate, request, passages), null)
  assert.equal(parseOptions("{", request, passages), null)
  assert.equal(read(rows).length, 3)
})
