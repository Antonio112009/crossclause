// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { compareDealReports, dealTargets } from "../../../src/lib/deal-consistency.ts"
import { confirmed, rechecked } from "./deal-fixture.mjs"

test("REV-017 require an agreed source with precedence and match fresh evidence independently of order", () => {
  const priority = { standing: "agreed", priority: "source" }
  const eligible = dealTargets(confirmed, [
    { ...priority, standing: "proposed" }, priority, { ...priority, priority: "unknown" }, priority,
  ])
  assert.deepEqual(eligible.map(item => item.finding), [4])
  const checked = compareDealReports(confirmed, rechecked, [3, 4])
  assert.deepEqual(checked.changes.map(item => [item.state, item.quote]),
    [["matched", "1 March 2027"], ["matched", "within 21 days"]])
  assert.equal(checked.extra, 0)
})

test("REV-017 keep unresolved and new concerns visible without inferring agreement from silence or another clause", () => {
  const payment = rechecked[0]
  const result = rows => compareDealReports(confirmed, rows, [4])
  for (const row of [null, { ...payment, source: 1 }, { ...payment, clause: "2" }, { ...payment, term: "21 days" }]) {
    assert.equal(result(row ? [row] : []).changes[0].state, "unconfirmed")
  }
  assert.equal(result([payment, { ...payment, status: "unclear" }]).changes[0].state, "outstanding")
  const next = result([{ ...payment, status: "conflict" }, { ...rechecked[1], status: "missing", clause: null, wording: "" }])
  assert.equal(next.extra, 1)
  assert.equal(next.changes[0].state, "outstanding")
})
