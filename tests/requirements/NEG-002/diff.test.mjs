// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { compareReturn } from "../../../src/lib/negotiation-diff.ts"

const clause = (number, heading, text) => ({ clause: number, heading, text, id: "id-" + number, current: text, conflict: false })
const payment = clause("1", "Payment", "The client must pay within 14 days.")
const liability = clause("2", "Liability", "Liability is capped at £5,000.")
const approval = clause("3", "Approval", "Approval is required. Silence does not count.")
const sent = [payment, liability, approval]
const revised = "The client must pay within 45 days."
const paymentChange = { clause: "1", kind: "replace", incoming: revised, uncertain: false }
const omitted = { clause: "2", kind: "omit", incoming: "", uncertain: true }
const addition = incoming => ({ clause: null, kind: "add", incoming, uncertain: true })
const block = ({ clause, heading, text }) => clause + ". " + heading + "\n" + text

test("NEG-002 separates an extended payment period from a missing cap, using the sent wording even after local edits", () => {
  const base = [{ ...payment, current: revised, conflict: true }, liability, approval]
  const before = structuredClone(base)
  const changes = compareReturn(base, "1. Payment\n" + revised + "\n" + block(approval))
  assert.deepEqual(changes, [paymentChange, omitted])
  assert.deepEqual(compareReturn(base, revised + "\n" + approval.text), [{ ...paymentChange, uncertain: true }, omitted])
  const short = clause("2", "Invoice period", "14 days")
  assert.deepEqual(compareReturn([payment, short], payment.text + "\n45 days"),
    [{ clause: "2", kind: "replace", incoming: "45 days", uncertain: true }])
  assert.deepEqual(base, before)
})

test("NEG-002 aligns numbered Word headings past a contents list and leaves the preamble available to check", () => {
  const cover = "Draft\nAgreement\nContents\n1. Payment\n2. Liability\n3. Approval"
  const changes = compareReturn(sent, [cover, block(payment), block(approval)].join("\r\n"))
  assert.deepEqual(changes, [omitted, addition(cover)])
  const firstRemoved = compareReturn(sent, [cover, block(liability), block(approval)].join("\n"))
  assert.deepEqual(firstRemoved, [{ ...omitted, clause: "1" }, addition(cover)])
})

test("NEG-002 preserves changed qualifications, references and amounts in nested or unnumbered multi-line sections", () => {
  const sub = clause("1.2", "Late payment", "14 days after notice. See clause 3.")
  const text = "14 days after notice unless disputed.\nSee clause 3.1."
  const base = [payment, sub, liability, approval]
  const incoming = [block(payment), "1.2. Late payment", text, "Liability", "Liability is capped at £500.",
    "Approval", "Approval is required.", "Silence does count."].join("\n")
  assert.deepEqual(compareReturn(base, incoming), [
    { clause: "1.2", kind: "replace", incoming: text, uncertain: false },
    { clause: "2", kind: "replace", incoming: "Liability is capped at £500.", uncertain: false },
    { clause: "3", kind: "replace", incoming: "Approval is required.\nSilence does count.", uncertain: false },
  ])
  assert.deepEqual(compareReturn(sent, sent.map(block).join("\n").replace("required. Silence", "required.\nSilence")), [])
})

test("NEG-002 marks reordering and keeps unfamiliar sections separate from the numbered originals", () => {
  const extra = "4. Renewals\nRenewal is automatic."
  const changes = compareReturn(sent, [block(approval), block(payment), block(liability), extra].join("\n"))
  assert.deepEqual(changes, [{ clause: "3", kind: "move", incoming: block(approval), uncertain: true }, addition(extra)])
  const moved = "2. Approval\n" + approval.text
  assert.deepEqual(compareReturn(sent, [block(payment), moved].join("\n")),
    [{ clause: "3", kind: "move", incoming: moved, uncertain: true }, omitted])
})

test("NEG-002 preserves competing replacements without assigning one clause twice or guessing between equally close alternatives", () => {
  const competing = "1. Payment\nPayment is in advance."
  const changes = compareReturn([payment], "1. Payment\n" + revised + "\n" + competing)
  assert.deepEqual(changes, [{ ...paymentChange, uncertain: true }, addition(competing)])
  const similar = clause("2", "Support", "The client must pay within 21 days.")
  assert.deepEqual(compareReturn([payment, similar], revised),
    [{ ...omitted, clause: "1" }, omitted, addition(revised)])
})

test("NEG-002 a partial response affects just its named clause and a missing target never implies a deletion", () => {
  assert.deepEqual(compareReturn(sent, revised, "1"), [paymentChange])
  assert.deepEqual(compareReturn(sent, revised, "9"), [addition(revised)])
  assert.deepEqual(compareReturn(sent, "  \n "), [])
  assert.deepEqual(compareReturn(sent, payment.text, "1"), [])
})

test("NEG-002 a badly segmented file stays intact for manual review without generating thousands of suggested changes", () => {
  const text = "new\n".repeat(30_000).trim()
  assert.deepEqual(compareReturn(sent, text), [addition(text)])
})
