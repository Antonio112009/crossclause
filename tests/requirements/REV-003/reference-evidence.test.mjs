// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { unresolvedReferenceExcerpts } from "../../../src/lib/integrity-reference-evidence.ts"

const text = value => ({ type: "text", text: value })
const reference = (target, wording) => ({ type: "reference", attrs: { target, wording } })
const paragraph = (...content) => ({ type: "paragraph", content })

test("REV-003 reference evidence keeps the first passage per missing destination in document order", () => {
  const body = { type: "doc", content: [
    paragraph(text("See "), reference("payment", "quoted prices"), text(" for the fee.")),
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [
      paragraph(text("Read "), reference("business-day"), text(" and "), reference("services"), text(" first.")),
      paragraph(reference("definitions", "other label"), reference("payment", "same destination")),
    ] }] }] },
  ] }
  assert.deepEqual(unresolvedReferenceExcerpts(body, ["services", "acceptance"], ["definitions", "payment"]), [
    { missingReference: "payment", before: "See ", label: "quoted prices (unresolved reference)", after: " for the fee." },
    { missingReference: "definitions", before: "Read ", label: "Unresolved reference", after: " and Clause 1 first." },
  ])
})

test("REV-003 long reference evidence keeps bounded Unicode context around the cited wording", () => {
  const context = "📝".repeat(220)
  const body = { type: "doc", content: [paragraph(text(context), reference("payment", "payment detail"), text(context))] }
  const [evidence] = unresolvedReferenceExcerpts(body, ["services"], ["payment"])
  assert.equal(evidence.before, "…" + "📝".repeat(100))
  assert.equal(evidence.after, "📝".repeat(100) + "…")
  assert.equal(evidence.label, "payment detail (unresolved reference)")
})
