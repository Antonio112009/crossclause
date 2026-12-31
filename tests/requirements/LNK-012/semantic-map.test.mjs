// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { affectedNodes, projectLinkMap, referenceChain, withWorkingDraft } from "../../../src/lib/project-link-map.ts"

const paragraph = (...content) => [{ type: "paragraph", content }]
const wording = text => paragraph({ type: "text", text })
function source(id, project) {
  const draft = structuredClone(readDraft(null))
  for (const clause of draft.order) draft.clauses[clause].content = wording("Synthetic wording.")
  return { id, project, href: "/" + id, title: id, draft }
}
const local = { id: "one", source: "p/a", from: "payment", target: "p/a", clause: "acceptance", changed: false, canRemove: true }
const across = { ...local, id: "two", target: "q/a", canRemove: false }

test("LNK-012 a dependency mark alone makes a saved wording review stale", () => {
  const a = source("p/a")
  const saved = projectLinkMap([a], [], [local])
  saved.contracts[0].canTrial = true
  saved.contracts[0].revision = 4
  const copy = withWorkingDraft(saved, a)
  assert.equal(copy.workingChanges, undefined)
  assert.equal(copy.contracts[0].revision, 4)
  assert.equal(copy.contracts[0].canTrial, true)
  a.draft.clauses.payment.content[0].content[0].marks = [
    { type: "dependency", attrs: { target: "acceptance", relationship: "obligation" } },
  ]
  const edited = withWorkingDraft(saved, a)
  assert.deepEqual(edited.contracts[0].nodes, copy.contracts[0].nodes)
  assert.equal(edited.workingChanges, true)
})

test("LNK-012 merges confirmation with a written reference and preserves each independently", () => {
  const a = source("p/a")
  a.draft.clauses.payment.content = paragraph({ type: "reference", attrs: { target: "acceptance" } })
  const written = projectLinkMap([a], [])
  const saved = projectLinkMap([a], [], [local])
  const semantic = { id: local.id, changed: false, canRemove: true }
  assert.ok(written.links[0].quote)
  assert.deepEqual(saved.links, [{ ...written.links[0], semantic }])
  assert.deepEqual(withWorkingDraft(saved, a).links, saved.links)
  assert.deepEqual(withWorkingDraft(saved, source("p/a")).links, [
    { from: "p/a:payment", to: "p/a:acceptance", types: [], semantic: { ...semantic, changed: true } },
  ])
  assert.deepEqual(withWorkingDraft(written, a).links, written.links)
})

test("LNK-012 checks both endpoints for unsaved changes and preserves the saved review warning", () => {
  const a = source("p/a"), b = source("q/a", "Other project")
  const saved = projectLinkMap([a, b], [], [across])
  saved.editor = { organisationId: "org", actorId: "actor" }
  const edit = (contract, clause) => {
    const copy = structuredClone(contract)
    copy.draft.clauses[clause].content = wording("New terms.")
    return withWorkingDraft(saved, copy)
  }
  assert.equal(edit(a, "services").links[0].semantic.changed, false)
  assert.equal(edit(a, "payment").links[0].semantic.changed, true)
  assert.equal(edit(b, "acceptance").links[0].semantic.changed, true)
  assert.deepEqual(edit(a, "payment").editor, saved.editor)
  assert.ok(!saved.links[0].semantic.canRemove)
  const changed = projectLinkMap([a, b], [], [{ ...across, changed: true }])
  assert.equal(withWorkingDraft(changed, a).links[0].semantic.changed, true)
})

test("LNK-012 follows confirmed links across projects and back once, even after dropping the written link", () => {
  const a = source("p/a"), b = source("q/a", "Other project")
  const id = "11111111-1111-4111-8111-111111111111"
  a.draft.clauses.payment.content = paragraph({ type: "textVariable", attrs: referenceVariable(id, "clause 4") })
  const back = { ...across, id: "three", source: "q/a", from: "acceptance", target: "p/a", clause: "payment" }
  const written = { id, source: "p/a", target: "q/a", clause: "acceptance", relationship: "obligation" }
  const saved = projectLinkMap([a, b], [written], [across, back, { ...local, from: "services", clause: "payment" }])
  assert.equal(saved.links.length, 3)
  assert.deepEqual(saved.links[0].references, [id])
  const live = withWorkingDraft(saved, source("p/a"))
  assert.equal(live.links.length, 3)
  assert.deepEqual(live.links[0].types, [])
  assert.equal(live.links[0].references, undefined)
  assert.deepEqual(referenceChain(live, "p/a:payment").links.map(link => link.semantic.id), ["two", "three"])
  assert.deepEqual(affectedNodes("q/a:acceptance", live.links), [
    { id: "p/a:payment", via: [] }, { id: "p/a:services", via: ["p/a:payment"] },
  ])
})

test("LNK-012 ignores self links, absent clauses and inaccessible contracts without leaving a marker", () => {
  const a = source("p/a"), b = source("q/a", "Other project")
  const saved = projectLinkMap([a, b], [], [across])
  assert.deepEqual(withWorkingDraft(saved, { ...a, draft: removeClause(a.draft, "payment") }).links, [])
  const empty = projectLinkMap([a], [])
  assert.deepEqual(projectLinkMap([a], [], [across, { ...local, clause: local.from }]), empty)
  b.draft = removeClause(b.draft, "acceptance")
  assert.deepEqual(projectLinkMap([a, b], [], [across]), empty)
})
