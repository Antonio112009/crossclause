// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { disabledAiPolicy, parseAiPolicy, parsePounds } from "../../../src/lib/ai-policy.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("MDL-003 pound limits convert to integer pence without rounding or accepting an unknown price", () => {
  for (const [amount, pence] of [["0", 0], ["0.01", 1], ["0.29", 29], ["1,5", 150], ["19,99", 1999], ["1000000.00", 100_000_000]]) {
    assert.equal(parsePounds(amount), pence, amount)
  }
  for (const amount of [null, 0, "", "unknown", "-0.01", "1e3", "0.001", "1,000.00", "1000000.01"]) {
    assert.equal(parsePounds(amount), null, String(amount))
  }
  const grant = {
    ...disabledAiPolicy(), enabled: true, provider: "openai", purposes: ["chat"], fields: ["question"],
    projectIds: [randomUUID()], monthlyPence: 100_000_000, runPence: 100_000_000,
  }
  assert.deepEqual(parseAiPolicy(grant), grant)
  for (const limits of [
    { monthlyPence: 100_000_001 }, { monthlyPence: 10, runPence: 11 }, { runPence: -1 },
    { monthlyPence: 1.5, runPence: 1 }, { runPence: 0.5 }, { runPence: null },
  ]) {
    assert.equal(parseAiPolicy({ ...grant, ...limits }), null, JSON.stringify(limits))
  }
})

test("MDL-003 only authorised calls reserve the organisation budget once across concurrent projects and policy revisions", () =>
  runBrowserFixture("tests/requirements/MDL-003/reservations-postgres.mjs"))
