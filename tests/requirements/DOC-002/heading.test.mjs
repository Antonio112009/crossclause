// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { mergeClause } from "../../../src/lib/clause-merge.ts"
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

test("DOC-002 clause origins survive a separate heading change during co-editing", () => {
  const base = { type: "doc", attrs: { title: "Services" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Supply the goods." }] }] }
  const local = { ...base, attrs: { title: "Delivery", originalTitle: "Services" } }
  const origin = { operation: "merge", clause: "services", heading: "Services", source: "acceptance", sourceHeading: "Delivery and acceptance" }
  const saved = { ...base, attrs: { ...base.attrs, origins: [origin] },
    content: [...base.content, { type: "paragraph", content: [{ type: "text", text: "Agree an inspection date." }] }] }
  assert.deepEqual(mergeClause(base, local, saved), { draft: { ...saved, attrs: { ...local.attrs, origins: [origin] } } })
  assert.deepEqual(mergeClause(base, saved, local), { draft: { ...saved, attrs: { ...local.attrs, origins: [origin] } } })
})

test("DOC-002 saved origins validate identifiers and preserve the original headings", () => {
  const prior = structuredClone(readDraft(null))
  const origin = { operation: "merge", clause: "services", heading: "Services", source: "acceptance", sourceHeading: "Acceptance" }
  prior.clauses.services.attrs = { title: "Revised services", origins: [origin, { ...origin, sourceHeading: "Later heading" }] }
  const saved = readDraft(JSON.stringify({ version: 3, ...prior }))
  assert.deepEqual(saved.clauses.services.attrs.origins, [origin])
  prior.clauses.services.attrs.origins = [{ ...origin, source: "invalid anchor" }]
  assert.throws(() => readDraft(JSON.stringify({ version: 3, ...prior })), /Invalid clause origin/)
})

test("DOC-002 overlapping wording changes retain the origins from each structural alternative", () => {
  const base = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Supply the goods." }] }] }
  const extra = text => ({ type: "paragraph", content: [{ type: "text", text }] })
  const origin = { operation: "merge", clause: "services", heading: "Services", source: "acceptance", sourceHeading: "Acceptance" }
  const mine = { ...base, attrs: { origins: [origin] }, content: [...base.content, extra("Agree an inspection date.")] }
  const saved = { ...base, content: [...base.content, extra("Supply spare parts too.")] }
  assert.deepEqual(mergeClause(base, mine, saved), { variants: { mine, saved } })
  assert.deepEqual(mergeClause(base, saved, mine), { variants: { mine: saved, saved: mine } })
})
