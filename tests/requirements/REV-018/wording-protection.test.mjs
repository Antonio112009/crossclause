// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { localTrial } from "../../../src/lib/wording-local.ts"
import { localProtection } from "../../../src/lib/wording-protection.ts"

const delivery = "The supplier must deliver the brochures within 20 days after signature."
const fees = "The customer must pay the invoice within 30 days."
const cap = "Each party’s total liability is limited to 150% of the Charges."

test("REV-018 distinguish earlier delivery from feasibility for both alternatives against one original", () => {
  const root = "one:delivery", artwork = "two:artwork"
  const map = {
    contracts: [
      { nodes: [{ key: root, text: delivery }] },
      { nodes: [{ key: artwork, text: "The customer may provide final artwork up to 15 days after signature." }] },
    ],
    links: [{ from: artwork, to: root, types: ["obligation"] }], unresolved: [],
  }
  for (const days of [10, 18]) {
    const option = delivery.replace("20", String(days))
    const args = { before: "20 days", after: days + " days" }
    assert.deepEqual(localProtection(delivery, option), {
      supplier: { level: "weaker", message: "lessTime", args },
      customer: { level: "stronger", message: "earlier", args },
    })
    for (const side of ["supplier", "customer"]) {
      const rows = localTrial(map, root, option, side)
      assert.equal(rows.find(r => r.key === root).kind, side === "supplier" ? "loss" : "followUp")
      assert.equal(rows.find(r => r.key === artwork).kind, days === 10 ? "conflict" : "followUp")
    }
  }
})

test("REV-018 distinguish payment flexibility from certainty of receiving payment", () => {
  const later = localProtection(fees, fees.replace("30", "45"))
  assert.equal(later.customer.message, "moreTime")
  assert.equal(later.supplier.message, "later")
  const optional = fees.replace("must", "may")
  assert.deepEqual(localProtection(fees, optional), {
    supplier: { level: "weaker", message: "noPromise" },
    customer: { level: "stronger", message: "discretion" },
  })
  assert.deepEqual(localProtection(optional, fees), {
    supplier: { level: "stronger", message: "promise" },
    customer: { level: "weaker", message: "duty" },
  })
  const russian = "Исполнитель должен доставить товар в течение 20 дней после подписания договора."
  assert.equal(localProtection(russian, russian.replace("20", "12")).supplier.level, "weaker")
  assert.equal(localProtection(russian, russian.replace("должен", "может")).customer.message, "noPromise")
})

test("REV-018 reciprocal caps change recovery and exposure together while a one-sided limit shifts risk", () => {
  for (const [percentage, message] of [["120%", "bothLower"], ["180%", "bothHigher"]]) {
    const proposal = localProtection(cap, cap.replace("150%", percentage))
    assert.deepEqual(proposal.customer, proposal.supplier)
    assert.deepEqual(proposal.supplier, { level: "mixed", message, args: { before: "150%", after: percentage } })
  }
  const unilateral = "The supplier’s liability is capped at £12,000."
  const higher = localProtection(unilateral, unilateral.replace("12", "30"))
  assert.equal(higher.supplier.message, "moreExposure")
  assert.equal(higher.customer.message, "moreRecovery")
  const lower = localProtection(unilateral, unilateral.replace("12", "10"))
  assert.equal(lower.supplier.message, "lessExposure")
  assert.equal(lower.customer.message, "lessRecovery")
  const russian = "Ответственность заказчика ограничена 50% стоимости заказа."
  assert.equal(localProtection(russian, russian.replace("50%", "80%")).customer.level, "weaker")
})

test("REV-018 identify the change to a unilateral exit right and the likely objection", () => {
  const mutual = "Either party may terminate this agreement on written notice."
  const supplierOnly = mutual.replace("Either party", "The supplier")
  assert.deepEqual(localProtection(mutual, supplierOnly), {
    supplier: { level: "stronger", message: "soleExit" },
    customer: { level: "weaker", message: "noExit" },
  })
  assert.deepEqual(localProtection(supplierOnly, mutual), {
    supplier: { level: "weaker", message: "sharedRisk" },
    customer: { level: "stronger", message: "sharedExit" },
  })
  const exit = "Каждая сторона вправе расторгнуть договор по уведомлению."
  assert.equal(localProtection(exit, exit.replace("Каждая сторона", "Клиент")).customer.message, "soleExit")
})

test("REV-018 withhold directional claims when the basis, actor, conditions or meaning are unclear", () => {
  assert.equal(localProtection(fees, fees.trim() + " ").supplier.level, "unchanged")
  for (const [original, variant] of [
    [fees, ""],
    [fees, fees.replace("must", "must not")],
    [fees, fees.replace("30 days", "10 working days")],
    [fees + " " + delivery, fees.replace("30", "45") + " " + delivery.replace("20", "15")],
    [delivery, delivery.replace("20 days after signature", "10 days after approval")],
    [cap, cap.replace("150% of the Charges", "120% of the fees received")],
    ["English law applies.", "French law applies."],
    ["The supplier may terminate.", "The supplier must terminate."],
    ["The customer must pay a third party.", "The customer may pay a third party."],
    ["The supplier may refund the deposit if requested.", "The supplier must refund the deposit if requested."],
  ]) {
    const result = localProtection(original, variant)
    assert.equal(result.supplier.level, "uncertain", variant)
    assert.equal(result.customer.level, "uncertain", variant)
  }
})
