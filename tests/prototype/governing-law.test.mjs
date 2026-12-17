// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { governingLawName, parseGoverningLaw } from "../../src/lib/governing-law.ts"

test("LAW-001 governing law stays open or is an explicitly selected legal system", () => {
  assert.equal(parseGoverningLaw(null, ""), null)
  assert.equal(parseGoverningLaw("", "England and Wales"), null)
  assert.equal(governingLawName(parseGoverningLaw("EW", "")), "England and Wales")
  assert.equal(governingLawName(parseGoverningLaw("SC", "")), "Scotland")
  assert.equal(governingLawName(parseGoverningLaw("NI", "")), "Northern Ireland")
  assert.deepEqual(parseGoverningLaw("other", " California, United States "), {
    code: "other", customName: "California, United States",
  })
  assert.equal(parseGoverningLaw("other", ""), undefined)
  assert.equal(parseGoverningLaw("other", "legal\nname"), undefined)
  assert.equal(parseGoverningLaw("__proto__", ""), undefined)
})
