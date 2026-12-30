// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { legalSearchUrl } from "../../../src/lib/legal-search.ts"

test("LAW-007 offline and empty searches supply no external link", () => {
  for (const kind of ["legislation", "judgment"]) {
    assert.equal(legalSearchUrl(kind, "Payment", false), null)
    assert.equal(legalSearchUrl(kind, " \n\t ", true), null)
  }
})

test("LAW-007 a title and case keywords use separate official search destinations", () => {
  assert.equal(legalSearchUrl("legislation", "  Companies Act 2006  ", true),
    "https://www.legislation.gov.uk/all?title=Companies+Act+2006")
  assert.equal(legalSearchUrl("judgment", "late payment", true),
    "https://caselaw.nationalarchives.gov.uk/search?query=late+payment")
})

test("LAW-007 punctuation and multilingual text stay inside a single search parameter", () => {
  const query = 'Smith & Co + "оплата" ?x=2&query=fee#§3 / 50% ⚖️'
  for (const [kind, parameter] of [["legislation", "title"], ["judgment", "query"]]) {
    const url = new URL(legalSearchUrl(kind, query, true))
    assert.deepEqual([...url.searchParams], [[parameter, query]])
    assert.equal(url.hash, "")
  }
})
