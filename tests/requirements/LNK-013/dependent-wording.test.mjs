// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getSchema } from "@tiptap/core"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { brokenLinks } from "../../../src/lib/broken-links.ts"
import { moveClauseBranch } from "../../../src/lib/clause-hierarchy.ts"
import { clauseImpact, clausesAffectedByEdits, relatedClauseIds } from "../../../src/lib/clause-impact.ts"
import { changedMoveReferences } from "../../../src/lib/clause-move.ts"
import { clientDraftFromEditor, editorDocument, extensions, mergeClausesInEditor, clauseMergeLinks, draftFromEditor, readDraft,
  references, remapDraftAnchors, removeClause } from "../../../src/lib/contract.ts"
import { changeDependency, dependencyRanges, dependencySelection, dependentWording } from "../../../src/lib/dependent-wording.ts"
import { mergeClause } from "../../../src/lib/clause-merge.ts"
import { newContractTable } from "../../../src/lib/contract-tables.ts"
import { writeDraftDocx } from "../../../src/lib/docx.ts"
import { linkExcerpt, linkMap } from "../../../src/lib/link-map.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const depends = (target, relationship = "exception") => ({ type: "dependency", attrs: { target, relationship } })
const text = (value, ...marks) => ({ type: "text", text: value, ...(marks.length && { marks }) })
const paragraph = (...content) => ({ type: "paragraph", content })
const schema = getSchema(extensions)

function fixture(bodies) {
  const draft = structuredClone(readDraft(null))
  for (const id of draft.order) draft.clauses[id].content = bodies[id] ?? [paragraph(text("Synthetic wording."))]
  return readDraft(JSON.stringify({ version: 3, ...draft }))
}

/** Runs the editor commands against a document without a browser. */
function editorFor(draft) {
  const editor = { isEditable: true, schema, state: EditorState.create({ schema, doc: schema.nodeFromJSON(editorDocument(draft)) }) }
  editor.view = { dispatch: transaction => { editor.state = editor.state.apply(transaction) } }
  editor.commands = { command: run => {
    const { tr } = editor.state
    const done = run({ state: editor.state, tr, editor })
    if (done) editor.view.dispatch(tr)
    return done
  } }
  return editor
}

const qualified = () => fixture({ payment: [paragraph(text("Interest does not accrue ", depends("services")),
  text("while disputed", depends("services"), { type: "bold" }), text("."))] })

test("LNK-013 a marked passage survives saving, formatting and an insertion inside it", () => {
  assert.deepEqual(dependentWording(qualified().clauses.payment, "payment"),
    [{ target: "services", relationship: "exception", paragraph: 0, start: 0, end: 2 }])
  const inserted = fixture({ payment: [paragraph(text("Interest ", depends("services")), { type: "footnote", attrs: { text: "Note" } },
    text("does not accrue", depends("services")), text(" here. "), text("Again", depends("services")))] })
  assert.deepEqual(dependentWording(inserted.clauses.payment, "payment").map(({ start, end }) => [start, end]), [[0, 3], [4, 5]])
})

test("LNK-013 the same words can depend on several clauses and never on their own", () => {
  const draft = fixture({ payment: [paragraph(text("one ", depends("services")),
    text("two", depends("services"), depends("acceptance", "obligation"), depends("payment")), text(" three", depends("acceptance", "obligation")))] })
  assert.deepEqual(dependentWording(draft.clauses.payment, "payment").map(({ target, start, end }) => [target, start, end]),
    [["services", 0, 2], ["acceptance", 1, 3]])
  assert.throws(() => fixture({ payment: [paragraph(text("one", depends("elsewhere")))] }), /Invalid target/)
})

test("LNK-013 impact analysis follows dependent wording and leaves explicit references as they were", () => {
  const draft = fixture({ payment: qualified().clauses.payment.content,
    termination: [paragraph(text("See "), { type: "reference", attrs: { target: "payment" } })] })
  assert.deepEqual(clauseImpact(draft, "services"), [{ clause: "payment", via: [] }, { clause: "termination", via: ["payment"] }])
  assert.deepEqual(relatedClauseIds(draft, "payment"), ["services", "termination"])
  assert.deepEqual(references(draft.clauses.payment), [])
  const edited = structuredClone(draft)
  edited.clauses.services.content = [paragraph(text("Changed."))]
  assert.deepEqual(clausesAffectedByEdits(draft, edited), new Set(["services", "payment", "termination"]))
})

test("LNK-013 the move review lists dependent wording whose destination changes its number", () => {
  const draft = qualified()
  const [change, ...rest] = changedMoveReferences(draft, moveClauseBranch(draft, "services", 1))
  assert.deepEqual(change, { source: "payment", target: "services", paragraph: 0, inline: 0, before: "Clause 2", after: "Clause 3",
    dependent: true, passage: "Interest does not accrue while disputed" })
  assert.deepEqual(rest, [])
  assert.deepEqual(changedMoveReferences(draft, moveClauseBranch(draft, "confidentiality", 1)), [])
})

test("LNK-013 the link map marks dependent wording and reports a removed destination", () => {
  const draft = qualified()
  assert.deepEqual(linkMap(draft).links, [{ from: "payment", to: "services", types: ["exception"], dependent: true }])
  assert.deepEqual(linkExcerpt(draft.clauses.payment, "services", draft.order, "payment"),
    { before: "", words: "Interest does not accrue while disputed", after: "." })
  const removed = removeClause(draft, "services")
  assert.deepEqual(linkMap(removed), { links: [], unresolved: [
    { from: "payment", target: "services", dependent: true, wording: "Interest does not accrue while disputed" }] })
  assert.deepEqual(brokenLinks(removed, new Set()), [], "Lists of broken references keep to explicit references")
})

test("LNK-013 a copy points to its own clauses and a client copy contains no mark", () => {
  const draft = qualified()
  const ids = new Map(draft.order.map(id => [id, `clause-${randomUUID()}`]))
  const copy = remapDraftAnchors(draft, id => ids.get(id))
  assert.equal(dependentWording(copy.clauses[ids.get("payment")], ids.get("payment"))[0].target, ids.get("services"))
  const client = clientDraftFromEditor(draft, { title: "Synthetic terms", supplier: "", client: "" })
  assert.deepEqual(client.clauses.find(({ id }) => id === "payment").blocks[0].content, [
    { kind: "text", text: "Interest does not accrue ", marks: [] }, { kind: "text", text: "while disputed", marks: ["bold"] },
    { kind: "text", text: ".", marks: [] }])
  assert.doesNotMatch(JSON.stringify(client), /dependency|exception/)
})

test("LNK-013 a passage is adjusted within one paragraph and refuses stale or unsuitable words", () => {
  const editor = editorFor(fixture({ payment: [paragraph(text("One two three "), text("code", { type: "code" }))] }))
  const [start] = [...Array(editor.state.doc.content.size).keys()].filter(at => editor.state.doc.nodeAt(at)?.text?.startsWith("One two"))
  const select = (from, to) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start + from, start + to)))
  select(3, 8)
  const range = dependencySelection(editor.state.selection)
  assert.deepEqual(range, { clause: "payment", from: start + 4, to: start + 7 }, "Spaces around the words stay outside")
  const marked = { ...range, target: "services", relationship: "exception" }
  const before = editor.state.doc
  assert.equal(changeDependency(editor, before, null, marked), "saved")
  assert.equal(changeDependency(editor, before, null, marked), "stale")
  assert.equal(changeDependency(editor, editor.state.doc, marked, marked), "unchanged")
  assert.equal(changeDependency(editor, editor.state.doc, marked, { ...marked, to: start + 18 }), "unavailable")
  assert.equal(changeDependency(editor, editor.state.doc, marked, { ...marked, from: start }), "saved")
  assert.deepEqual(dependencyRanges(editor.state.doc, "payment"), [{ ...marked, from: start }])
  assert.equal(changeDependency(editor, editor.state.doc, { ...marked, from: start }, null), "saved")
  assert(editor.state.doc.eq(before))
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5, start + 3)))
  assert.equal(dependencySelection(editor.state.selection), null)
})

test("LNK-013 passages in lists and tables keep their own words", () => {
  const table = newContractTable(2, 2, true, [["Item", "Rule"], ["Late fee", "Unless disputed"]])
  const cell = table.content[1].content[1].content[0]
  cell.content[0].marks = [depends("services")]
  const editor = editorFor(fixture({ payment: [paragraph(text("Opening.")),
    { type: "bulletList", content: [
      { type: "listItem", content: [paragraph(text("First point"))] },
      { type: "listItem", content: [paragraph(text("Second "), text("point", depends("acceptance")))] }] },
    table, paragraph(text("Closing "), text("words", depends("services", "obligation")))] }))
  const quotes = () => dependencyRanges(editor.state.doc, "payment").map(({ target, from, to }) =>
    [target, editor.state.doc.textBetween(from, to)])
  assert.deepEqual(quotes(), [["acceptance", "point"], ["services", "Unless disputed"], ["services", "words"]])
  const [, inTable] = dependencyRanges(editor.state.doc, "payment")
  assert.equal(changeDependency(editor, editor.state.doc, inTable, { ...inTable, from: inTable.from + "Unless ".length }), "saved")
  assert.deepEqual(quotes(), [["acceptance", "point"], ["services", "disputed"], ["services", "words"]])
  assert.equal(changeDependency(editor, editor.state.doc, dependencyRanges(editor.state.doc, "payment")[1], null), "saved")
  assert.deepEqual(quotes(), [["acceptance", "point"], ["services", "words"]])
})

test("LNK-013 a mark survives a colleague's edit elsewhere in the clause and conflicts over the same words", () => {
  const body = (...content) => ({ type: "doc", content: [paragraph(...content)] })
  const base = body(text("Interest does not accrue while disputed."))
  const marked = body(text("Interest does not accrue "), text("while disputed", depends("services")), text("."))
  const elsewhere = body(text("Late interest does not accrue while disputed."))
  for (const [mine, saved] of [[marked, elsewhere], [elsewhere, marked]]) {
    const { draft } = mergeClause(base, mine, saved)
    assert.deepEqual(draft.content, [paragraph(text("Late interest does not accrue "), text("while disputed", depends("services")), text("."))])
  }
  const same = body(text("Interest does not accrue while contested."))
  assert(mergeClause(base, marked, same).variants, "Both versions stay available when the marked words changed")
})

test("LNK-013 a Word copy keeps the wording and carries no mark", async () => {
  const directory = await mkdtemp(join(tmpdir(), "crossclause-dependency-"))
  try {
    const copy = await writeDraftDocx(clientDraftFromEditor(qualified(), { title: "Synthetic terms", supplier: "", client: "" }))
    const file = join(directory, "copy.docx")
    await writeFile(file, Buffer.from(await copy.arrayBuffer()))
    const parts = execFileSync("unzip", ["-p", file], { encoding: "latin1" })
    assert(parts.includes("Interest does not accrue ") && parts.includes("while disputed"))
    assert.doesNotMatch(parts, /dependency|dependent|exception/i)
  } finally {
    await rm(directory, { recursive: true })
  }
})

test("LNK-013 merging clauses redirects dependent wording and drops what became internal", () => {
  const merge = redirect => {
    const editor = editorFor(fixture({
      services: [paragraph(text("First", depends("acceptance")))], acceptance: [paragraph(text("Second", depends("services")))],
      payment: [paragraph(text("Third ", depends("acceptance")), text("part", depends("acceptance"), { type: "italic" }))],
    }))
    const { doc } = editor.state
    const pair = { first: doc.child(1), second: doc.child(2) }
    const links = clauseMergeLinks(doc, "acceptance", "services")
    assert.deepEqual(links, { direct: 1, definedTerms: 0 })
    assert(mergeClausesInEditor(editor, pair, links, redirect))
    const draft = draftFromEditor(editor.state.doc)
    assert.deepEqual(dependentWording(draft.clauses.services, "payment"), [])
    return dependentWording(draft.clauses.payment, "payment").map(({ target }) => target)
  }
  assert.deepEqual(merge(true), ["services"])
  assert.deepEqual(merge(false), ["acceptance"])
})

test("LNK-013 marks, adjusts, reviews and removes dependent wording in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-013/dependent-wording-browser.mjs"))
