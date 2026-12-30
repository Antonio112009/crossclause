// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { parseExperienceCommand, suggestExperience } from "../../../src/lib/company-experience.ts"
import { prepareExperience } from "../../../src/lib/experience-rules.ts"

const rework = { topic: "rework", safeguards: ["charge", "approval"], scope: "all" }
const positive = "Additional revisions require prior written approval and are charged separately."
const draft = (...lines) => ({
  order: ["services"],
  clauses: { services: { type: "doc", content: lines.map(text => ({ type: "paragraph", content: [{ type: "text", text }] })) } },
})
const check = (...lines) => prepareExperience(draft(...lines))

test("SIM-004 a suggestion has no memory of the customer, figures or source language", () => {
  const note = "Acme Ltd refused to pay £2300 for extra revisions and rework."
  assert.deepEqual(suggestExperience(note), rework)
  const other = suggestExperience("Клиент из Лондона не оплатил 5 дополнительных доработок.")
  assert.deepEqual(other, rework)
  other.safeguards.pop()
  assert.deepEqual(suggestExperience(note), rework)
  assert.equal(suggestExperience("Unfamiliar issue with a shipment"), null)
  for (const [text, topic] of [
    ["Invoice overdue", "payment"], ["Не приняли проект", "acceptance"], ["Расторгли договор", "termination"],
    ["Source code was used before payment", "handover"], ["Delayed supplies", "delay"],
  ]) assert.equal(suggestExperience(text)?.topic, topic)
})

test("SIM-004 the command boundary rejects private text, invented criteria, duplicate choices and invalid versions", () => {
  const id = randomUUID()
  const command = { action: "propose", id, version: 0, spec: rework }
  assert.deepEqual(parseExperienceCommand(command), command)
  for (const value of [undefined, "note", null, {}, { ...command, note: "Acme" }, { ...command, version: 1 },
    { ...command, id: "Acme" }, { ...command, action: "withdraw" }, { action: "activate", id, version: 0 },
    { action: "read", revision: 1, text: "" }, { action: "read", revision: -1 },
    { action: "withdraw", id, version: 1, spec: rework }, { action: "pause", id, version: 0 },
    ...[{ note: "Acme" }, { topic: "Acme" }, { scope: "other" }, { safeguards: ["approval", "approval"] },
      { safeguards: [] }, { safeguards: ["Acme"] }, { safeguards: "charge" }]
      .map(change => ({ ...command, spec: { ...rework, ...change } }))]) {
    assert.equal(parseExperienceCommand(value), null)
  }
})

test("SIM-004 unpaid revisions need both safeguards, with explicit exceptions and unrelated terms kept separate", () => {
  assert.deepEqual(check(positive)(rework), { status: "matched", missing: [], clauses: [{ id: "services", label: "1" }] })
  assert.deepEqual(check("Extra work requires written approval.", "Travel is charged separately.")(rework).missing, ["charge"])
  assert.equal(check("Extra work", "requires written approval and is charged separately.")(rework).status, "missing")
  for (const adverse of ["Revisions are free of charge.", "Additional revisions do not require written approval.",
    "Revisions may be charged separately.", "Revisions require no prior written approval.", "All extra work is included in the price."]) {
    assert.equal(check(positive, adverse)(rework).status, "conflict", adverse)
  }
  const blank = check("Services commence in April.")
  assert.equal(blank(rework).status, "missing")
  assert.equal(blank({ ...rework, scope: "relevant" }).status, "outside")
  assert.equal(check("We offer extra revisions.")({ ...rework, scope: "relevant" }).status, "missing")
  const bad = prepareExperience({ order: ["missing"], clauses: {} })
  assert.equal(bad(rework).status, "failed")
})

test("SIM-004 a single pass checks multiple company events, returning only clause coordinates", () => {
  const cases = [
    ["payment", "The invoice is due within 30 business days."],
    ["acceptance", "Rejection requires written notice within 5 days."],
    ["termination", "Termination requires written notice and payment for work completed."],
    ["handover", "Ownership transfers upon full payment."],
    ["delay", "A delay requires written notice and an extension of time."],
  ]
  const evaluate = check(...cases.map(([, line]) => line))
  for (const [topic, text] of cases) {
    const spec = suggestExperience(text)
    assert.equal(spec.topic, topic)
    assert.equal(evaluate(spec).status, "matched")
    assert.equal(evaluate({ ...spec, topic: "unknown" }).status, "failed")
  }
  assert.deepEqual(evaluate(rework), { status: "missing", missing: rework.safeguards, clauses: [] })
})
