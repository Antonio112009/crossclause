// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { memoryConflicts } from "../../../src/server/memory-conflicts.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-003 local conflict signals require the same profile, assertions and surrounding wording", () => {
  const fact = (id, text, clientId = null, kind = "confirmed") => ({ id, text, clientId, kind })
  const facts = [
    fact("a", "We have insurance."), fact("b", "We don't have insurance."),
    fact("c", "Клиент работает в США.", "one"), fact("d", "Клиент не работает в США", "one"),
    fact("e", "Оплата в течение 14 дней.", "one"), fact("f", "Оплата в течение 45 дней", "one"),
    fact("g", "Deposit due in 14 days."), fact("h", "DEPOSIT due in 30 days"),
    fact("i", "Balance due in 45 days"), fact("j", "Оплата в течение 30 дней", "two"),
    fact("k", "We have insurance", null, "unknown"), fact("l", "We have no insurance", null, "hypothetical"),
    fact("m", "We do not have insurance for projects abroad."),
    fact("n", "Клиент не работает в США", "two"), fact("o", "We have no insurance?"),
    fact("p", "Project A1 is insured."), fact("q", "Project A2 is insured."),
    fact("r", "У нас есть страховка."), fact("s", "У нас нет страховки."),
    fact("t", "We do not have no insurance."),
  ]
  const reported = { left: "b", right: "a", reason: "reported" }
  const expected = [
    { left: "c", right: "d", reason: "opposite" },
    { left: "e", right: "f", reason: "quantity" },
    { left: "g", right: "h", reason: "quantity" },
    { left: "r", right: "s", reason: "opposite" },
  ]
  assert.deepEqual(memoryConflicts(facts, []), [{ left: "a", right: "b", reason: "opposite" }, ...expected])
  assert.deepEqual(memoryConflicts(facts, [reported, reported, { ...reported, right: "missing" },
    { ...reported, right: "e" }, { ...reported, left: "a", right: "b" }]), [reported, ...expected])
})

test("AST-003 retaining a possible conflict is private, atomic and bound to both current versions", () =>
  runBrowserFixture("tests/requirements/AST-003/conflicts-postgres.mjs"))
