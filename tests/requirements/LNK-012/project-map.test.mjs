// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { referenceChain, affectedNodes, projectLinkMap, withWorkingDraft } from "../../../src/lib/project-link-map.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const link = target => ({ type: "reference", attrs: { target } })
const paragraph = (...content) => ({ type: "paragraph", content })
const text = value => ({ type: "text", text: value })
const [first, second] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]
const outside = (id, wording) => ({ type: "textVariable", attrs: referenceVariable(id, wording) })

function source(id, change, project) {
  const draft = structuredClone(readDraft(null))
  for (const clause of draft.order) draft.clauses[clause].content = [paragraph(text("Synthetic wording."))]
  change?.(draft.clauses)
  return { id, title: "Contract " + id, href: "/" + id, ...(project && { project }), draft }
}
const row = (id, from, target, clause) => ({ id, source: from, target, clause, relationship: "obligation" })
const pairs = map => map.links.map(({ from, to }) => `${from} > ${to}`)

test("LNK-012 keeps clauses with the same identifier in two contracts apart", () => {
  const a = source("a", clauses => { clauses.payment.content = [paragraph(link("acceptance")), paragraph(text("Pay under "), outside(first, "clause 4 of B"), text("."))] })
  const b = source("b")
  const map = projectLinkMap([a, b], [row(first, "a", "b", "acceptance")])
  assert.deepEqual(pairs(map), ["a:payment > a:acceptance", "a:payment > b:acceptance"])
  assert.deepEqual(map.links[1].quote, { before: "Pay under ", words: "clause 4 of B", after: "." })
  assert.deepEqual(affectedNodes("b:acceptance", map.links), [{ id: "a:payment", via: [] }])
  assert.equal(new Set(map.contracts.flatMap(contract => contract.nodes.map(node => node.key))).size, a.draft.order.length * 2)
})

test("LNK-012 follows a cycle between two contracts once", () => {
  const a = source("a", clauses => { clauses.payment.content = [paragraph(outside(first, "clause 4 of B"))] })
  const b = source("b", clauses => {
    clauses.acceptance.content = [paragraph(link("services"))]
    clauses.services.content = [paragraph(outside(second, "clause 5 of A"))]
  })
  const graph = projectLinkMap([a, b], [row(first, "a", "b", "acceptance"), row(second, "b", "a", "payment")])
  const { links } = graph
  const traced = referenceChain(graph, "a:payment")
  assert.deepEqual(traced.contracts.map(item => item.nodes.length), [1, 2])
  assert.equal(traced.links.length, 3)
  assert.deepEqual(affectedNodes("a:payment", links), [
    { id: "b:services", via: [] }, { id: "b:acceptance", via: ["b:services"] },
  ])
})

test("LNK-012 leaves out unused, inaccessible and unrelated contracts", () => {
  const a = source("a", clauses => { clauses.payment.content = [paragraph(outside(first, "clause 4 of B"))] })
  const other = source("b", clauses => { clauses.payment.content = [paragraph(link("acceptance"))] }, "Other project")
  // The stored link is no longer in the text.
  assert.deepEqual(projectLinkMap([source("a"), other], [row(first, "a", "b", "acceptance")]).contracts.map(item => item.id), ["a"])
  // A draft can hold a link whose row the viewer cannot read.
  const hidden = projectLinkMap([a], [])
  assert.deepEqual([hidden.links, hidden.unresolved, hidden.contracts.length], [[], [], 1])
  assert.deepEqual(projectLinkMap([a, other], [row(first, "a", "b", "acceptance")]).contracts.map(item => item.project), [undefined, "Other project"])
})

test("LNK-012 reports a link to a clause removed from another contract", () => {
  const a = source("a", clauses => { clauses.payment.content = [paragraph(outside(first, "clause 4 of B"))] })
  const b = source("b")
  b.draft = removeClause(b.draft, "acceptance")
  const map = projectLinkMap([a, b], [row(first, "a", "b", "acceptance")])
  assert.deepEqual([map.links, map.unresolved], [[], [{ from: "a:payment", target: "b:acceptance", wording: "clause 4 of B" }]])
  // A broken link alone does not bring in another project's contract.
  assert.deepEqual(projectLinkMap([a, { ...b, project: "Other project" }], [row(first, "a", "b", "acceptance")]).contracts.map(item => item.id), ["a"])
})

test("LNK-012 puts the working draft in place of its saved copy", () => {
  const a = source("a", clauses => {
    clauses.payment.content = [paragraph(outside(first, "clause 4 of B"))]
    clauses.services.content = [paragraph(link("acceptance"))]
  })
  const b = source("b", clauses => { clauses.definitions.content = [paragraph(outside(second, "clause 5 of A"))] })
  const saved = projectLinkMap([a, b], [row(first, "a", "b", "acceptance"), row(second, "b", "a", "payment")])
  assert.deepEqual(pairs(withWorkingDraft(saved, a)), ["a:services > a:acceptance", "a:payment > b:acceptance", "b:definitions > a:payment"])

  // An unsaved edit adds a link inside the draft and drops the reference to the other contract.
  const edited = { ...a, draft: structuredClone(a.draft) }
  edited.draft.clauses.payment.content = [paragraph(link("services"))]
  assert.deepEqual(pairs(withWorkingDraft(saved, edited)),
    ["a:services > a:acceptance", "a:payment > a:services", "b:definitions > a:payment"])
  // A clause removed in the draft takes its links with it.
  assert.deepEqual(pairs(withWorkingDraft(saved, { ...a, draft: removeClause(a.draft, "payment") })), ["a:services > a:acceptance"])
  // Without the saved map, the draft still shows its own links.
  assert.deepEqual(pairs(withWorkingDraft({ contracts: [], links: [], unresolved: [] }, a)), ["a:services > a:acceptance"])
})

test("LNK-012 follows a chain between contracts and projects and forgets a revoked one in Chromium", { timeout: 120_000 }, () =>
  runBrowserFixture("tests/requirements/LNK-012/project-map-browser.mjs", { ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1" }))
