// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { checkPlaybook, pauseAfterStep, validPlaybookInput } from "../../../src/lib/agent-playbooks.ts"
import { planKinds } from "../../../src/lib/chat-review-plan.ts"

const condition = (phrase, mode = "required") => ({ name: "Test", phrase, mode, severity: "high" })
const plan = { name: "Delivery", role: "supplier", goal: "Review before sending.", profile: "counsel", clientId: null,
  contractType: "", steps: planKinds, pause: "high", rules: [condition("payment before delivery")] }

test("AST-001 playbooks allow all eight distinct checks without carrying approvals, evidence or conversation state", () => {
  assert(validPlaybookInput(plan))
  for (const extra of ["memory", "conversation", "research", "approval", "negotiation", "issue", "revision", "route",
    "clientName", "snapshot", "after", "monthlyPence", "depth", "consent"]) {
    assert(!validPlaybookInput({ ...plan, [extra]: "private" }))
  }
  for (const patch of [
    { steps: ["integrity", "integrity"] }, { steps: [] }, { steps: ["unknown"] }, { profile: "custom" },
    { rules: Array(11).fill(condition("a")) }, { rules: [condition(" ")] }, { rules: [condition("a", "other")] },
    { rules: [{ ...condition("x"), test: true }] }, { rules: [{ ...condition("x"), severity: "urgent" }] },
    { name: " " }, { clientId: "unknown" }, { contractType: "x".repeat(161) }, { pause: "sometimes" },
  ]) assert(!validPlaybookInput({ ...plan, ...patch }))
})

test("AST-001 playbook wording checks preserve clause boundaries and treat symbols and numbers literally", () => {
  const clauses = [
    { label: "1. Price", text: "The price is £140. (a+b) Paid in full. Оплата\n  в срок. Payment before" },
    { label: "2. Insurance", text: "Delivery to an uninsured location. Оплата в срок. Cafe\u0301." },
  ]
  const rules = [condition("£14"), condition("insured"), condition("payment before delivery"),
    condition("(a+b)"), condition("PAID  IN full"), condition("ОПЛАТА В СРОК", "forbidden"),
    condition(".*", "forbidden"), condition("café"), condition("страховка", "forbidden")]
  const result = checkPlaybook(rules, clauses)
  assert.deepEqual(result.map(item => item.flagged), [true, true, true, false, false, true, false, false, false])
  assert.deepEqual(result[5].matches, clauses.map(item => item.label))
  assert.deepEqual(checkPlaybook(rules, [clauses[0]])[5].matches, [clauses[0].label])
})

test("AST-001 pause decisions use only structured results for the current plan and step", () => {
  const step = { role: "assistant", text: "High risk mentioned in the contract", plan: { id: "a", stepIndex: 1 } }
  const high = { severity: "high", title: "Payment conflict" }
  const review = { findings: [high] }
  const check = (mode, result, negotiation) => pauseAfterStep(mode, [
    { ...step, plan: { id: "b", stepIndex: 1 }, review },
    { ...step, plan: { id: "a", stepIndex: 0 }, review },
    { ...step, role: "user", review },
    { ...step, ...result },
  ], "a", 1, negotiation)
  assert.equal(check("none", { review }), undefined)
  assert.equal(check("each", {}).reason, "each")
  assert.deepEqual(check("high", { review }), { reason: "high", text: high.title })
  assert.equal(check("high", { review: { findings: [] } }), undefined)
  assert.equal(check("issues", { review: { findings: [] } }), undefined)
  assert.equal(check("issues", { review: { findings: [{ ...high, severity: "low" }] } }).reason, "issues")
  assert.equal(check("issues", { plan: { ...step.plan, local: { attention: 2 } } }).reason, "issues")
  assert.equal(check("issues", { plan: { ...step.plan, local: { attention: 0 } } }), undefined)
  assert.equal(check("high", { plan: { ...step.plan, local: { attention: 2 } } }), undefined)
  assert.deepEqual(check("high", {}, { severity: "high", ourRisk: "Late payment" }), { reason: "high", text: "Late payment" })
  assert.equal(check("issues", {}).reason, "ungraded")
  assert.equal(pauseAfterStep("issues", [], "a", 1).reason, "missing")
})
