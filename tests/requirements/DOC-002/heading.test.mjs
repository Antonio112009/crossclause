// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { readDraft, remapDraftAnchors, targetTitle } from "../../../src/lib/contract.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-002 older clause identifiers retain a saved heading and its original title", () => {
  const prior = structuredClone(readDraft(null))
  prior.clauses.services.attrs = { title: "Work scope", originalTitle: "Scope of services" }
  const saved = readDraft(JSON.stringify({ version: 3, ...prior }))
  assert.deepEqual(saved.order, prior.order)
  assert.equal(targetTitle("services", saved.clauses), "Work scope")
  assert.equal(saved.clauses.services.attrs.originalTitle, "Scope of services")
  const keys = new Map(saved.order.map(id => [id, "clause-" + randomUUID()]))
  const copy = remapDraftAnchors(saved, id => keys.get(id))
  assert.equal(copy.clauses[keys.get("services")].attrs.originalTitle, "Scope of services")
})

test("DOC-002 renaming preserves references, saved headings and starter question links", () =>
  runBrowserFixture("tests/requirements/DOC-002/heading-browser.mjs"))
