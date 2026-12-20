// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { proposalRange, proposalReplacement } from "../../../src/lib/clause-proposals.ts"
import { readClauseProposalPassage, readDraft } from "../../../src/lib/contract.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-018 proposal context preserves the exact selected words and adjacent references", () => {
  const draft = readDraft(null)
  const paragraph = {
    type: "paragraph",
    content: [
      { type: "text", text: "See " },
      { type: "reference", attrs: { target: "payment" } },
      { type: "text", text: " and pay within 30 days." },
    ],
  }
  draft.clauses.definitions = { type: "doc", content: [paragraph, {
    type: "paragraph", content: [{ type: "text", text: "Another paragraph." }],
  }] }
  assert.deepEqual(readClauseProposalPassage(draft, "definitions", { from: 22, to: 29 }), {
    before: "See Clause 4 and pay within ", quote: "30 days", after: ".",
  })
  assert.equal(readClauseProposalPassage(draft, "definitions", { from: 4, to: 8 }), null)
  assert.equal(readClauseProposalPassage(draft, "definitions", { from: 25, to: 33 }), null)
  assert.equal(proposalRange("1", "1000001"), null)
  assert.equal(proposalRange("1e2", "110"), null)
  assert.equal(proposalReplacement("a\nb"), null)
  assert.equal(proposalReplacement("   "), null)
  assert.equal(proposalReplacement(" a "), " a ")
})

test("DOC-018 saved proposals keep their text, number, links and author through retries and clause moves", () =>
  runBrowserFixture("tests/requirements/DOC-018/record-proposal-browser.mjs"))
