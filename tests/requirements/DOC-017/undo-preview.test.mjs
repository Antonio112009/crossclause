// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { compareIntegrityFindings } from "../../../src/lib/draft-integrity.ts"
import { readDraft } from "../../../src/lib/contract.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-017 history previews and applies a safe inverse with attribution, retry and conflict checks", () =>
  runBrowserFixture("tests/requirements/DOC-017/undo-preview-browser.mjs"))

test("DOC-017 integrity comparison detects a changed unresolved destination at the same count", () => {
  const before = structuredClone(readDraft(null))
  const after = structuredClone(before)
  before.clauses.payment.content[0].content = [{ type: "reference", attrs: { target: "clause-e6274836-5667-4e16-ad96-4fa2a4d83410" } }]
  after.clauses.payment.content[0].content = [{ type: "reference", attrs: { target: "clause-659935be-1f93-4919-8e21-29d02a3cc09b" } }]
  const impact = compareIntegrityFindings(before, after)
  assert.equal(impact.introduced.length, 0)
  assert.equal(impact.cleared.length, 0)
  assert.equal(impact.changed.length, 1)
  assert.equal(impact.changed[0].before.count, 1)
  assert.equal(impact.changed[0].after.count, 1)
})
