// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { comparePassageWording } from "../../../src/lib/clause-wording-diff.ts"

const text = value => ({ type: "text", text: value })
const node = (type, ...content) => ({ type, content })
const paragraph = (...content) => node("paragraph", ...content)
const passage = (...blocks) => ({ body: node("doc", ...blocks), order: ["services"] })
const variable = value => ({
  type: "textVariable", attrs: { id: "00000000-0000-4000-8000-000000000001", name: "Deadline", value },
})

test("LNK-003 wording highlights follow amounts across formatting and contract structures", ({ mock }) => {
  let time = 0
  mock.method(Date, "now", () => {
    time += 20
    return time
  })
  const opening = text("Payment follows after ")
  const tens = { ...text("3"), marks: [{ type: "bold" }] }
  const units = text("0 days.")
  const deadline = variable("Friday")
  const replacementDeadline = variable("Monday")
  const newPeriod = text("14 days.")
  const reference = { type: "reference", attrs: { target: "services", wording: "See the service description" } }
  const note = { type: "footnote", attrs: { text: "Record the last confirmed notice." } }
  const replacementNote = { type: "footnote", attrs: { text: "Record the first confirmed notice." } }
  const table = value => node("table", node("tableRow", node("tableCell", paragraph(text("Deliver by "), value))))
  const list = footnote => node("orderedList", node("listItem", paragraph(reference, footnote)))
  const compared = comparePassageWording(
    passage(paragraph(opening, tens, units), table(deadline), list(note)),
    passage(paragraph(text("Payment follows after "), newPeriod), table(replacementDeadline), list(replacementNote)),
  )
  assert.equal(compared.state, "highlighted")
  const [left, right] = compared.highlights
  assert.deepEqual(left.get(tens), [{ start: 0, end: 1 }])
  assert.deepEqual(left.get(units), [{ start: 0, end: 1 }])
  assert.deepEqual(right.get(newPeriod), [{ start: 0, end: 2 }])
  assert.deepEqual(left.get(deadline), [{ start: 0, end: 6 }])
  assert.deepEqual(right.get(replacementDeadline), [{ start: 0, end: 6 }])
  assert.deepEqual(left.get(note), [{ start: 13, end: 17 }])
  assert.deepEqual(right.get(replacementNote), [{ start: 13, end: 18 }])
  assert.equal(left.has(opening), false)
  assert.equal(left.has(reference), false)
})

test("LNK-003 equal passages and oversized comparisons keep their saved wording", () => {
  const before = passage(paragraph(text("Pay the balance.")))
  const unchanged = passage(paragraph(text("Pay the "), { ...text("balance."), marks: [{ type: "bold" }] }))
  assert.deepEqual(comparePassageWording(before, unchanged), { state: "same" })
  const longer = passage(paragraph(text("Payment ".repeat(3_200))))
  assert.deepEqual(comparePassageWording(before, longer), { state: "manual" })
})
