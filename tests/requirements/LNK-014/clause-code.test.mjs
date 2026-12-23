// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clauseCodes, matchesClauseCode } from "../../../src/lib/clause-code.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const first = "clause-7f3a2b11-0000-4000-8000-000000000001"
const second = "clause-0c9d8e77-0000-4000-8000-000000000002"
const similar = "clause-7f3a2bc4-0000-4000-8000-000000000003"

test("LNK-014 an ID follows the clause identifier and not its position", () => {
  const codes = clauseCodes([first, second])
  assert.equal(codes.get(first), "C-7F3A2B")
  assert.deepEqual(clauseCodes([second, first]).get(first), codes.get(first))
})

test("LNK-014 two similar clauses receive longer distinct IDs that the short form still finds", () => {
  const codes = clauseCodes([first, second, similar])
  assert.deepEqual([...codes.values()], ["C-7F3A2B1", "C-0C9D8E", "C-7F3A2BC"])
  assert.deepEqual([...codes].filter(([, code]) => matchesClauseCode(code, "C-7F3A2B")).map(([id]) => id), [first, similar])
})

test("LNK-014 a query matches in either case, with or without the prefix, once it is long enough", () => {
  for (const query of ["C-7F3A2B", "c-7f3a2b", " 7f3a ", "7F3A2B"]) assert(matchesClauseCode("C-7F3A2B", query), query)
  for (const query of ["", "C-", "7", "7f3", "c-7f3", "3a2b", "7f3a2b9"]) assert(!matchesClauseCode("C-7F3A2B", query), query)
})

test("LNK-014 an ID survives a move, opens its clause and stays out of the client copy in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-014/clause-code-browser.mjs"))
