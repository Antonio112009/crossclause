// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseStrategy, strategyContext } from "../../../src/server/negotiation-strategy.ts"
import { terms, omission } from "../NEG-002/advice.mjs"
import { point, findings, confirmed } from "./strategy-example.mjs"

const payment = { ...point, clauseId: "payment", original: terms[0], heading: "Payment" }
const cap = { ...payment, clauseId: "cap", change: omission, original: terms[1], position: "", heading: "Liability" }
const request = { role: "supplier", reply: "What about 28 days?" }
const term = { number: 1, role: request.role, clauseId: "payment", agreed: confirmed, concession: "none", wording: "Old bid" }
const ledger = { rules: [{ kind: "payment", value: "30" }], terms: [term] }
const input = strategyContext(request, [payment], ledger)
const parse = (findings, data = input) => parseStrategy(JSON.stringify({ findings }), data)

test("NEG-005 require separate evidence for the request, intended position and letter with real rule and round references", () => {
  assert.deepEqual(parse(findings), findings)
  assert(!JSON.stringify(input).includes(term.wording))
  const conflict = strategyContext(request, [payment], ledger, new Set(["payment"]))
  assert.equal(conflict.changes[0].uncertain, true)
  assert.equal(parse([{ ...findings[0], status: "unchanged" }, ...findings.slice(1)], conflict), null)
  const [incoming, position, reply] = findings
  for (const bad of [
    [incoming, reply], [incoming, position, position], [...findings, reply], [null, position, reply],
    [incoming, { ...position, evidence: incoming.evidence }, reply], [incoming, position, { ...reply, source: "draft" }],
  ]) assert.equal(parse(bad), null)
  for (const invalid of [
    { item: "1" }, { item: 4 }, { evidence: "nothing" }, { evidence: "." }, { rule: null }, { rule: "1" },
    { rule: 2 }, { round: 2 }, { action: "<a>Follow</a>" }, { risk: "" }, { status: "approved" }, { decision: true },
    { status: "weaker", rule: null, round: null },
  ]) assert.equal(parse([{ ...incoming, ...invalid }, position, reply]), null)
  const json = JSON.stringify({ findings })
  assert.equal(parseStrategy(json.replace('"item":1', '"item":2,"item":1'), input), null)
  assert.equal(parseStrategy(json + " trailing instructions", input), null)
})

test("NEG-005 never transfer a prior agreement between clauses or unmatched additions, or clear an uncertain omission", () => {
  const extra = { ...cap, clauseId: null, heading: "", original: "",
    change: { clause: null, incoming: "A new cap.", kind: "add", uncertain: true } }
  const data = strategyContext(request, [payment, cap, extra], {
    ...ledger, terms: [term, { ...term, clauseId: null, agreed: "Unrelated addition" }],
  })
  assert.deepEqual(data.changes.map(change => change.prior.length), [1, 0, 0])
  const second = { ...findings[0], item: 2, evidence: terms[1], status: "unclear", round: null, rule: null }
  const third = { ...second, item: 3, evidence: extra.change.incoming }
  assert.equal(parse([...findings, second, third], data).length, 5)
  assert.equal(parse([...findings, { ...second, round: 1 }, third], data), null)
  assert.equal(parse([...findings, second, { ...third, status: "unchanged" }], data), null)
})
