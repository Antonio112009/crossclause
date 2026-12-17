// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { clauseImpact } from "../../../src/lib/clause-impact.ts"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const link = target => ({ type: "reference", attrs: { target } })

test("LNK-002 explicit references trace direct and indirect dependencies through a definition", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.acceptance.content[0].content.push(link("definitions"))
  assert.deepEqual(clauseImpact(draft, "definitions"), [
    { clause: "acceptance", via: [] }, { clause: "payment", via: ["acceptance"] },
  ])
  draft.clauses.payment.content[0].content.push(link("definitions"))
  assert.deepEqual(clauseImpact(draft, "definitions"), [
    { clause: "acceptance", via: [] }, { clause: "payment", via: [] },
  ])
})

test("LNK-002 cycles visit each saved clause once and removed targets have no affected paths", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.definitions.content[0].content.push(link("payment"))
  assert.deepEqual(clauseImpact(draft, "definitions"), [
    { clause: "acceptance", via: [] }, { clause: "payment", via: ["acceptance"] },
  ])
  assert.deepEqual(clauseImpact(removeClause(draft, "definitions"), "definitions"), [])
})

test("LNK-002 affected clauses open in the inspector without changing the drafting position in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-002/impact-browser.mjs"))
