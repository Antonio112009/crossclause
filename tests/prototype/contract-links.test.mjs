// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { test } from "node:test"
import { contractContinuation, contractLink, parseContractLink, signInLocation } from "../../src/lib/contract-links.ts"

const id = "a780ab2c-9876-1234-bcde-1234967805ef"
const draft = `/workspace/${id}/projects/${id}/contracts/${id}`

test("COL-001 internal links distinguish the live draft, a fixed revision and a stable clause", () => {
  const clause = `clause-${id}`
  assert.equal(contractLink(draft), draft)
  const fixedClause = contractLink(draft, { revision: 3, clause })
  assert.equal(fixedClause, `${draft}?revision=3&clause=${clause}`)
  assert.equal(contractContinuation(fixedClause), fixedClause)
  const missingReference = contractLink(draft, { revision: 3, clause, missingReference: "payment" })
  assert.equal(contractContinuation(missingReference), missingReference)
  for (const suffix of ["&missingReference=services", "&marker=1", "&note=" + id]) {
    assert.equal(contractContinuation(missingReference + suffix), undefined)
  }
  assert.equal(contractContinuation(draft + "?clause=services&missingReference=payment"), undefined)
  assert.equal(new URL(signInLocation("sign-in/second-factor", fixedClause), "https://example.test").searchParams.get("next"), fixedClause)
  assert.equal(parseContractLink({ revision: "0" }), null)
  assert.equal(parseContractLink({ clause: "clause-3" }), null)
})

test("COL-001 sign-in continuation accepts only canonical internal contract destinations", () => {
  assert.equal(contractContinuation("https://outside.example" + draft), undefined)
  assert.equal(contractContinuation("//outside.example" + draft), undefined)
  assert.equal(contractContinuation(draft + "?revision=1&revision=2"), undefined)
  assert.equal(contractContinuation(draft + "?next=//outside.example"), undefined)
  assert.equal(contractContinuation(draft + "#services"), undefined)
  assert.equal(contractContinuation([draft, draft]), undefined)
})

test("COL-001 passage links preserve both positions in one saved clause through sign-in", () => {
  const base = draft + "?revision=2&clause=services"
  const link = contractLink(draft, { revision: 2, clause: "services", range: { from: 11, to: 20 } })
  assert.equal(link, base + "&from=11&to=20")
  assert.equal(contractContinuation(link), link)
  for (const suffix of ["&from=1", "&to=1", "&from=11&to=11", "&from=0&to=3", "&from=1&to=502",
    "&from=1&to=2&marker=1", "&from=1&to=2&from=3", "&from=1&to=20&note=" + id]) {
    assert.equal(contractContinuation(base + suffix), undefined)
  }
  assert.equal(contractContinuation(draft + "?clause=services&from=1&to=2"), undefined)
})
