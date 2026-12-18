// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { readDraft, remapDraftAnchors, removeClause } from "../../../src/lib/contract.ts"
import { checkDraftIntegrity } from "../../../src/lib/draft-integrity.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("REV-002 empty bodies and absent link destinations are separate findings", () => {
  const draft = structuredClone(removeClause(readDraft(null), "definitions"))
  const existing = { type: "reference", attrs: { target: "acceptance" } }
  const broken = { type: "reference", attrs: { target: "business-day" } }
  draft.clauses.services.content[0].content = [broken, broken, existing, { type: "reference", attrs: { target: "definitions" } }]
  draft.clauses.confidentiality.content[0].content = [{ type: "hardBreak" }, { type: "text", text: " \u00a0" }]
  draft.clauses.termination.content[0].content = [existing]
  const result = checkDraftIntegrity(draft)
  assert.equal(result.coveredClauses, 5)
  assert.deepEqual(result.findings, [
    { kind: "broken-reference", clause: "services", heading: "1. Scope of services", count: 1, missing: ["definitions"] },
    { kind: "broken-reference", clause: "acceptance", heading: "2. Delivery and acceptance", count: 1, missing: ["definitions"] },
    { kind: "empty-clause", clause: "confidentiality", heading: "4. Confidentiality" },
  ])
})

test("REV-002 renumbered and copied references keep resolving to existing targets", () => {
  const draft = structuredClone(readDraft(null))
  draft.order.reverse()
  const ids = new Map(draft.order.map(anchor => [anchor, `clause-${randomUUID()}`]))
  const copied = remapDraftAnchors(draft, anchor => ids.get(anchor))
  assert.deepEqual(checkDraftIntegrity(draft), { coveredClauses: 6, findings: [] })
  assert.deepEqual(checkDraftIntegrity(copied), { coveredClauses: 6, findings: [] })
})

test("REV-002 a saved revision keeps its findings and reports uncovered linked schedules in Chromium and Markdown", () =>
  runBrowserFixture("tests/requirements/REV-002/integrity-browser.mjs"))

test("REV-002 private template input coverage is pinned, available after withdrawal and omitted for reviewers", () =>
  runBrowserFixture("tests/requirements/REV-002/required-inputs-browser.mjs"))
