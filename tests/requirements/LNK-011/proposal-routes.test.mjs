// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { contextualEdits, proposalRoutes } from "../../../src/lib/proposal-impact.ts"

test("LNK-011 show the whole clause with all accepted substitutions in source order", () => {
  const edits = [{ original: "30 days", replacement: "14 days" }, { original: "Customer", replacement: "Client" }]
  const diff = contextualEdits("The Customer pays within 30 days.", edits)
  assert.deepEqual(diff.parts.map(part => part.index), [1, 0])
  const render = field => diff.parts.map(part => part.before + part[field]).join("") + diff.tail
  assert.equal(render("original"), "The Customer pays within 30 days.")
  assert.equal(render("replacement"), "The Client pays within 14 days.")
  assert.equal(contextualEdits("Customer pays 30 days after Customer receives the invoice.", edits), null)
  assert.equal(contextualEdits("Customer pays within 30 days…", edits), null)
  assert.equal(contextualEdits("Client pays within 30 days.", edits), null)
  assert.equal(contextualEdits("Customer pays within 30 days.", [...edits, { original: "30", replacement: "14" }]), null)
})

test("LNK-011 give converging clauses the shortest visible route to any actual edit", () => {
  const locations = ["master", "schedule", "annex", "order", "terms"].map(contractId =>
    ({ projectId: "project", contractId, clause: "payment", revision: 1 }))
  const links = [[0,1], [1,0], [2,0], [3,2], [3,1], [4,3], [2,4]].map(([from,to]) =>
    ({ from, to, types: ["obligation"] }))
  const report = { status: "ready", locations, links, limited: false }
  const { changed, checks, within } = proposalRoutes([locations[0], locations[1], locations[0]], report)
  assert.equal(changed.length, 2)
  assert.deepEqual(within, links.slice(0, 2))
  assert.deepEqual(checks.map(({ row, path }) => [row.contractId, path.map(link => link.to)]),
    [["annex", [0]], ["order", [1]], ["terms", [3, 1]]])
  assert.equal(proposalRoutes([{ ...locations[0], revision: 2 }], report), null)
})
