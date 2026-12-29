// SPDX-License-Identifier: AGPL-3.0-only
import { contractTableExtensions, validContractTables } from "./contract-tables.ts"
import { getSchema, Mark, Node, type Editor, type JSONContent } from "@tiptap/core"
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history"
import { Fragment, type Mark as ProseMirrorMark, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model"
import { EditorState, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@tiptap/pm/state"
import StarterKit from "@tiptap/starter-kit"
import { noteText, validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"
import { proposalReplacement } from "./clause-proposals.ts"
import { Footnote } from "./document-footnotes.ts"
import { readTextVariable, textVariables, TextVariable } from "./text-variables.ts"
import { buildClauseOutline, changeClauseDepth, clauseNumber, clauseOutline, clauseWithParent, draftClauseOutline,
  moveClauseBranch, type ClauseNumbering, type ClauseOutline } from "./clause-hierarchy.ts"

export const clauses = [
  { id: "definitions", title: "Definitions" },
  { id: "services", title: "Scope of services" },
  { id: "acceptance", title: "Delivery and acceptance" },
  { id: "payment", title: "Fees and payment" },
  { id: "confidentiality", title: "Confidentiality" },
  { id: "termination", title: "Term and termination" },
] as const

type FixtureId = typeof clauses[number]["id"]
type AddedId = `clause-${string}`
export type ClauseId = FixtureId | AddedId
const businessDayPrefix = "business-day:"
type BusinessDayTarget = "business-day" | `${typeof businessDayPrefix}${AddedId}`
export type Target = ClauseId | BusinessDayTarget
export type Draft = Record<ClauseId, JSONContent>
export type OrderedDraft = { order: ClauseId[]; clauses: Draft }
export const initialOrder = clauses.map(clause => clause.id)

const fixtureTitles = new Map(clauses.map(({ id, title }) => [id, title]))
const structureChange = new PluginKey("crossclauseStructure")

export function targetClause(target: Target): ClauseId {
  if (isClauseId(target)) return target
  const clause = target.slice(businessDayPrefix.length)
  return isAddedId(clause) ? clause : "definitions"
}

export function targetTitle(target: Target, draft: Draft) {
  if (!isClauseId(target)) return "Business Day"
  return readTitle(draft[target]?.attrs?.title) ?? fixtureTitles.get(target as FixtureId) ?? "Untitled clause"
}

export function targetLabel(target: Target, numbering: ClauseNumbering) {
  const number = clauseNumber(targetClause(target), numbering)
  if (number === undefined) return "Unresolved reference"
  return isClauseId(target) ? "Clause " + number : "Defined term"
}

export const referenceWordingLimit = 120

export function referenceWording(value: unknown) {
  if (typeof value !== "string") return undefined
  const wording = value.trim()
  return wording && wording.length <= referenceWordingLimit && !/[\u0000-\u001f]/u.test(wording) ? wording : undefined
}

export const referenceRelationshipLabels = {
  "cross-reference": "Cross-reference", definition: "Definition", exception: "Exception",
  precedence: "Rule of precedence", obligation: "Obligation dependency",
} as const

export type ReferenceRelationship = keyof typeof referenceRelationshipLabels

export function referenceRelationship(value: unknown): ReferenceRelationship {
  return typeof value === "string" && Object.hasOwn(referenceRelationshipLabels, value)
    ? value as ReferenceRelationship : "cross-reference"
}

function referenceSource(target: Target, value: unknown, relation?: unknown) {
  const wording = referenceWording(value)
  const relationship = referenceRelationship(relation)
  return { target, ...(wording ? { wording } : {}), ...(relationship === "cross-reference" ? {} : { relationship }) }
}

function referenceAttributes(target: Target, numbering: ClauseNumbering, value: unknown, relation?: unknown) {
  const source = referenceSource(target, value, relation)
  const number = clauseNumber(targetClause(target), numbering)
  const unresolved = number === undefined
  const label = unresolved ? "Unresolved reference" : source.wording ?? (isClauseId(target) ? `Clause ${number}` : "Business Day")
  return { ...source, label, unresolved }
}

export function referenceText(target: Target, numbering: ClauseNumbering, wording?: unknown) {
  return referenceAttributes(target, numbering, wording).label
}

export function isTarget(value: unknown): value is Target {
  return isClauseId(value) || value === "business-day" || (
    typeof value === "string" && value.startsWith(businessDayPrefix) && isAddedId(value.slice(businessDayPrefix.length))
  )
}

function isAddedId(value: unknown): value is AddedId {
  return typeof value === "string" && /^clause-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
}

export const clauseTitleLimit = 96

function readTitle(value: unknown) {
  if (typeof value !== "string") return
  const title = value.trim()
  if (title && title.length <= clauseTitleLimit && !/[\0\r\n]/.test(title)) return title
}

type ClauseOrigin = {
  operation: "split" | "merge"
  clause: ClauseId
  heading: string
  source: ClauseId
  sourceHeading: string
}

export function clauseOriginKey({ operation, clause, source }: ClauseOrigin) {
  return `${operation}:${clause}:${source}`
}

export function readClauseOrigins(value: unknown): ClauseOrigin[] {
  if (value == null) return []
  if (!Array.isArray(value)) throw Error("Invalid clause origins")
  const origins = new Map<string, ClauseOrigin>()
  for (const item of value) {
    if (!item || typeof item !== "object") throw Error("Invalid clause origin")
    const { operation, clause, source, heading: recordedHeading, sourceHeading: recordedSource } = item
    const heading = readTitle(recordedHeading)
    const sourceHeading = readTitle(recordedSource)
    if ((operation !== "split" && operation !== "merge") || !isClauseId(clause) || !isClauseId(source) ||
      clause === source || !heading || !sourceHeading) throw Error("Invalid clause origin")
    const origin: ClauseOrigin = { operation, clause, heading, source, sourceHeading }
    const key = clauseOriginKey(origin)
    if (!origins.has(key)) origins.set(key, origin)
  }
  return [...origins.values()]
}

const text = (value: string): JSONContent => ({ type: "text", text: value })
const reference = (target: Target): JSONContent => ({ type: "reference", attrs: { target } })
const doc = (...runs: (string | JSONContent)[]): JSONContent => ({
  type: "doc",
  content: [{ type: "paragraph", content: runs.map(run => typeof run === "string" ? text(run) : run) }],
})

export const sample: Draft = {
  definitions: doc("Business Day means a day other than a Saturday, Sunday or public holiday in England on which banks in London are open for business."),
  services: doc("The Supplier will provide the services described in the agreed statement of work. Changes to scope, timing or fees must be agreed in writing by both parties."),
  acceptance: doc("The Client has five ", reference("business-day"), "s after delivery to accept the deliverables or notify the Supplier in writing of any material defects. The Supplier will correct notified defects and resubmit the deliverables for review."),
  payment: doc("The Client will pay each valid invoice within 30 days of acceptance under ", reference("acceptance"), ". The Supplier may issue an invoice once the deliverables have been accepted."),
  confidentiality: doc("Each party will keep the other party’s confidential information secure and use it only to perform this Agreement. Disclosure is permitted where required by law."),
  termination: doc("This Agreement continues until the services are complete. Either party may terminate it on written notice if a material breach remains unremedied for 14 days after written notice of the breach."),
}

export function isClauseId(value: unknown): value is ClauseId {
  return isAddedId(value) || (typeof value === "string" && fixtureTitles.has(value as FixtureId))
}

function validOrder(order: unknown): order is ClauseId[] {
  return Array.isArray(order) && order.length > 0 && order.every(isClauseId) && new Set(order).size === order.length
}

function documentOrder(document: ProseMirrorNode): ClauseId[] | undefined {
  const order: ClauseId[] = []
  document.forEach(node => {
    const id = node.attrs.id
    if (node.type.name === "clause" && isClauseId(id) && (!isAddedId(id) || readTitle(node.attrs.title))) {
      order.push(id)
    }
  })
  if (order.length === document.childCount && validOrder(order)) {
    return order
  }
}

function documentClauseOutline(document: ProseMirrorNode) {
  const order = documentOrder(document)
  return order && buildClauseOutline(order, (_, index) => document.child(index).attrs.parent)
}

function branchEndPosition(document: ProseMirrorNode, end: number) {
  return document.resolve(0).posAtIndex(end)
}

export const dependencyMark = "dependency"

function mapDependencies(node: JSONContent, change: (target: ClauseId) => ClauseId): JSONContent {
  if (!node.marks?.some(mark => mark.type === dependencyMark)) return node
  return { ...node, marks: node.marks.map(mark => mark.type === dependencyMark && isClauseId(mark.attrs?.target)
    ? { type: dependencyMark, attrs: { target: change(mark.attrs.target), relationship: referenceRelationship(mark.attrs.relationship) } }
    : mark) }
}

function projectInline(inline: JSONContent, order?: ClauseNumbering, nextFootnote?: () => number): JSONContent {
  const node = mapDependencies(inline, target => target)
  if (node.type === "reference" && isTarget(node.attrs?.target)) {
    const { target, wording, relationship } = node.attrs
    return { ...node, attrs: order ? referenceAttributes(target, order, wording, relationship) : referenceSource(target, wording, relationship) }
  }
  if (node.type === "footnote") {
    const text = noteText(node.attrs?.text)
    if (!text) throw Error("Invalid footnote")
    return { type: "footnote", attrs: nextFootnote ? { text, number: nextFootnote() } : { text } }
  }
  if (node.type === "textVariable") {
    const field = readTextVariable(node.attrs)
    if (!field) throw Error("Invalid text variable")
    return { ...node, attrs: field }
  }
  if (node.type === "orderedList") {
    return { type: "orderedList", attrs: listNumbering(node), content: node.content?.map(child => projectInline(child, order, nextFootnote)) }
  }
  return node.content
    ? { ...node, ...(node.attrs && { attrs: { ...node.attrs } }),
      content: node.content.map(child => projectInline(child, order, nextFootnote)) }
    : node
}

export function remapDraftAnchors(draft: OrderedDraft, anchor: (id: ClauseId) => AddedId): OrderedDraft {
  function remap(inline: JSONContent): JSONContent {
    const node = mapDependencies(inline, anchor)
    const target = node.attrs?.target
    if (node.type === "reference" && isTarget(target)) {
      const clause = anchor(targetClause(target))
      const updated: Target = isClauseId(target) ? clause : `${businessDayPrefix}${clause}`
      return { ...node, attrs: referenceSource(updated, node.attrs?.wording, node.attrs?.relationship) }
    }
    return node.content ? { ...node, content: node.content.map(remap) } : node
  }

  const clauses = Object.fromEntries(draft.order.map(id => {
    const original = remap(draft.clauses[id])
    const { origins: _origins, parent, ...attrs } = original.attrs ?? {}
    const body: JSONContent = { ...original, attrs: { ...attrs, title: targetTitle(id, draft.clauses) } }
    return [anchor(id), clauseWithParent(body, isClauseId(parent) ? anchor(parent) : null)]
  })) as Draft
  return { order: draft.order.map(anchor), clauses }
}

const listNodes = new Set(["bulletList", "orderedList"])
export const contractListDepth = 9
const numberingTypes = ["1", "a", "A", "i", "I"] as const
export type ListNumberingType = typeof numberingTypes[number]

export function listNumbering(node: JSONContent) {
  const start = node.attrs?.start
  const type = numberingTypes.find(value => value === node.attrs?.type) ?? "1"
  return { start: Number.isInteger(start) && start >= 0 && start <= 2_147_483_647 ? start as number : 1, type }
}

function validListDepth(document: ProseMirrorNode) {
  let valid = true
  document.descendants((node, position) => {
    if (!valid || !listNodes.has(node.type.name)) return valid
    const resolved = document.resolve(position)
    let level = 1
    for (let depth = 1; depth <= resolved.depth; depth++) {
      if (listNodes.has(resolved.node(depth).type.name)) level++
    }
    valid = level <= contractListDepth
    return valid
  })
  return valid
}

const Clause = Node.create({
  name: "clause",
  content: "(paragraph | bulletList | orderedList | table | pageBreak)+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ id: { default: null }, number: { default: null }, title: { default: null }, originalTitle: { default: null },
    origins: { default: null, rendered: false }, parent: { default: null, rendered: false }, depth: { default: 0, rendered: false } }),
  parseHTML: () => [{
    tag: "section[data-clause]",
    contentElement: ".clause-body",
    getAttrs: node => {
      const id = node.getAttribute("data-clause")
      return isClauseId(id) ? { id, title: node.querySelector("h3")?.getAttribute("data-clause-title") } : false
    },
  }],
  renderHTML: ({ node }) => {
    const title = readTitle(node.attrs.title) ?? fixtureTitles.get(node.attrs.id) ?? ""
    const depth = node.attrs.depth as number
    return ["section", { class: "clause", "data-clause": node.attrs.id, ...(depth > 0 && { "data-clause-depth": depth }) },
      ["h3", { contenteditable: "false", "data-clause-title": title,
        ...(depth > 0 && { "aria-level": depth + 3, style: `margin-inline-start:${Math.min(depth, 4) * .75}rem` }) },
        ["span", {}, (node.attrs.number ?? "") + "."], " " + title],
      ["div", { class: "clause-body" }, 0],
    ]
  },
  addProseMirrorPlugins: () => [new Plugin({
    filterTransaction: (transaction, state) => {
      if (!transaction.docChanged) return true
      const next = documentClauseOutline(transaction.doc)
      if (!next || !validListDepth(transaction.doc) || !validContractTables(transaction.doc)) return false
      if (transaction.getMeta(structureChange) || isHistoryTransaction(transaction)) return true
      const before = documentClauseOutline(state.doc)
      // Only a structural command or its history may change clause anchors or parents.
      return before?.size === next.size && [...before].every(([id, entry]) => next.get(id)?.parent === entry.parent)
    },
    appendTransaction: (transactions, _, state) => {
      if (!transactions.some(transaction => transaction.docChanged)) return
      const outline = documentClauseOutline(state.doc)
      if (!outline) return
      const { tr } = state
      normaliseContractMarkup(tr, outline)
      if (transactions.some(transaction => transaction.getMeta(structureChange))) return closeHistory(tr)
      return tr.docChanged ? tr : undefined
    },
  })],
})

function normaliseContractMarkup(tr: Transaction, outline: ClauseOutline) {
  let footnote = 0
  let clause: unknown
  tr.doc.descendants((node, pos) => {
    // Pasting or merging can bring dependent wording into the clause it depends on.
    for (const mark of node.marks) {
      if (mark.type.name === dependencyMark && mark.attrs.target === clause) tr.removeMark(pos, pos + node.nodeSize, mark)
    }
    if (node.type.name === "clause") {
      clause = node.attrs.id
      const entry = outline.get(node.attrs.id)
      if (entry && (node.attrs.number !== entry.number || node.attrs.depth !== entry.depth)) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, number: entry.number, depth: entry.depth })
      }
    }
    if (node.type.name === "reference" && isTarget(node.attrs.target)) {
      const attrs = referenceAttributes(node.attrs.target, outline, node.attrs.wording, node.attrs.relationship)
      if (node.attrs.label !== attrs.label || node.attrs.unresolved !== attrs.unresolved) {
        tr.setNodeMarkup(pos, undefined, attrs)
      }
    }
    if (node.type.name === "footnote") {
      footnote += 1
      if (node.attrs.number !== footnote) tr.setNodeMarkup(pos, undefined, { ...node.attrs, number: footnote })
    }
  })
}

export function editorDocument(draft: OrderedDraft): JSONContent {
  const outline = clauseOutline(draft)
  let footnote = 0
  const nextFootnote = () => ++footnote
  return { type: "doc", content: [...outline.values()].map(({ id, number, parent, depth }) => {
    const body = draft.clauses[id]
    const origins = readClauseOrigins(body.attrs?.origins)
    return {
      type: "clause", attrs: {
        id, number, title: targetTitle(id, draft.clauses),
        ...(parent && { parent, depth }), originalTitle: readTitle(body.attrs?.originalTitle),
        ...(origins.length ? { origins } : {}),
      },
      content: projectInline(body, outline, nextFootnote).content,
    }
  }) }
}

export function draftFromEditor(document: ProseMirrorNode): OrderedDraft {
  const outline = documentClauseOutline(document)
  if (!outline) throw Error("Invalid clause structure")
  const order = [...outline.keys()]
  const bodies = Object.fromEntries([...outline.values()].map(({ id, start, parent }) => {
    const node = document.child(start)
    const body = projectInline({ type: "doc", content: node.toJSON().content })
    const fallback = fixtureTitles.get(id as FixtureId)
    const title = readTitle(node.attrs.title) ?? fallback
    const original = readTitle(node.attrs.originalTitle)
    if (title && title !== fallback) body.attrs = { title }
    if (original && original !== title) body.attrs = { ...body.attrs, originalTitle: original }
    const origins = readClauseOrigins(node.attrs.origins)
    if (origins.length) body.attrs = { ...body.attrs, origins }
    return [id, clauseWithParent(body, parent)]
  })) as Draft
  return { order, clauses: bodies }
}

export function replaceDraftInEditor(editor: Editor, draft: OrderedDraft) {
  editor.commands.command(({ state, tr }) => {
    const content = state.schema.nodeFromJSON(editorDocument(draft))
    if (content.eq(state.doc)) return true

    const current = clauseAt(state.selection.$head)
    const target = current && draft.order.includes(current) ? current : draft.order[0]
    const previousPosition = current === target ? clauseStart(state.doc, target) : undefined
    closeHistory(tr).setMeta(structureChange, true).setMeta("addToHistory", false).setMeta("preventUpdate", true)
    tr.replaceWith(0, state.doc.content.size, content.content)
    const position = clauseStart(tr.doc, target)
    if (position === undefined) throw Error("The replacement clause is missing")
    const offset = previousPosition === undefined ? 0 : Math.max(0, state.selection.head - previousPosition)
    const bounds = tr.doc.resolve(position)
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(bounds.end(1) - 1, position + offset)), -1))
    return true
  })
}

export function moveClause(draft: OrderedDraft, id: ClauseId, direction: -1 | 1): OrderedDraft | undefined {
  return moveClauseBranch(draft, id, direction)
}

export function addClause(draft: OrderedDraft, after: ClauseId, id: ClauseId, value: string): OrderedDraft | undefined {
  const title = readTitle(value)
  const entry = clauseOutline(draft).get(after)
  if (!title || !isAddedId(id) || !entry || draft.order.includes(id)) return
  const order = [...draft.order]
  order.splice(entry.end, 0, id)
  const body = clauseWithParent({ type: "doc", attrs: { title }, content: [{ type: "paragraph" }] }, entry.parent)
  return { order, clauses: { ...draft.clauses, [id]: body } }
}

export function addClauseInEditor(editor: Editor, after: ClauseId, id: ClauseId, title: string) {
  return editor.commands.command(({ state, tr }) => {
    const next = addClause(draftFromEditor(state.doc), after, id, title)
    if (!next) return false
    const replacement = state.schema.nodeFromJSON(editorDocument(next))
    closeHistory(tr).setMeta(structureChange, true)
    tr.replaceWith(0, state.doc.content.size, replacement.content)
    const start = clauseStart(tr.doc, id)
    if (start === undefined) throw Error("Inserted clause is missing")
    tr.setSelection(TextSelection.create(tr.doc, start))
    return true
  })
}

export type ClauseSplitPoint = {
  source: ClauseId
  original: ProseMirrorNode
  index: number
  offset: number
}

export function clauseSplitPoint(editor: Editor): ClauseSplitPoint | undefined {
  const { empty, $from } = editor.state.selection
  if (!editor.isEditable || !empty || $from.depth !== 2 || $from.parent.type.name !== "paragraph") return
  const source = clauseAt($from)
  if (!source) return
  const original = $from.node(1)
  const index = $from.index(1)
  const offset = $from.parentOffset
  if ((!index && !offset) || (index === original.childCount - 1 && offset === $from.parent.content.size)) return
  return { source, original, index, offset }
}

type SplitReference = {
  position: number
  sourceTitle: string
  sourceNumber: number
  occurrence: number
  wording: string
  before: string
  after: string
}

export function reviewClauseSplit(editor: Editor) {
  const point = clauseSplitPoint(editor)
  if (!point) return
  const document = editor.state.doc
  const links: SplitReference[] = []
  const occurrences = new Map<number, number>()
  const dependentWording = countDependencies(document, point.source)
  let definedTerms = 0
  document.descendants((node, position) => {
    const target = node.attrs.target
    if (node.type.name !== "reference" || !isTarget(target) || targetClause(target) !== point.source) return
    if (target !== point.source) {
      definedTerms++
      return
    }
    const resolved = document.resolve(position)
    const { parent, parentOffset } = resolved
    const source = resolved.node(1)
    const sourceNumber = resolved.index(0) + 1
    const occurrence = (occurrences.get(sourceNumber) ?? 0) + 1
    occurrences.set(sourceNumber, occurrence)
    const start = Math.max(0, parentOffset - 70)
    const endOfLink = parentOffset + node.nodeSize
    const end = Math.min(parent.content.size, endOfLink + 70)
    links.push({
      position, sourceNumber, occurrence,
      sourceTitle: source.attrs.title,
      wording: node.attrs.label,
      before: (start ? "…" : "") + parent.textBetween(start, parentOffset, " ", splitContextText),
      after: parent.textBetween(endOfLink, end, " ", splitContextText) + (end < parent.content.size ? "…" : ""),
    })
  })
  return { point, document, links, definedTerms, dependentWording }
}

function splitContextText(node: ProseMirrorNode) {
  return node.attrs.label ?? node.attrs.value ?? " "
}

export function splitClauseInEditor(editor: Editor, review: NonNullable<ReturnType<typeof reviewClauseSplit>>,
  id: ClauseId, value: string, redirected: readonly number[]) {
  const title = readTitle(value)
  if (!title || !editor.isEditable || !isAddedId(id)) return false
  const eligible = new Set(review.links.map(link => link.position))
  if (redirected.some(position => !eligible.has(position))) return false
  const { point } = review
  return editor.commands.command(({ state, tr }) => {
    if (!state.doc.eq(review.document)) return false
    const outline = documentClauseOutline(state.doc)
    const entry = outline?.get(point.source)
    const start = clauseStart(state.doc, point.source)
    if (!entry || !outline || start === undefined || outline.has(id)) return false
    const position = state.doc.resolve(start).before(1)
    const insertAt = branchEndPosition(state.doc, entry.end)
    // The reviewed positions still match the draft until the clause is split.
    for (const at of redirected) tr.setNodeAttribute(at, "target", id)
    const clause = tr.doc.nodeAt(position)
    if (!clause) throw Error("The reviewed clause is missing")
    const children: ProseMirrorNode[] = []
    clause.forEach(child => children.push(child))
    const { index, offset } = point
    const paragraph = children[index]
    const before = children.slice(0, index)
    const after = children.slice(index + 1)
    if (offset > 0) before.push(paragraph.cut(0, offset))
    if (offset < paragraph.content.size || !paragraph.content.size) after.unshift(paragraph.cut(offset))
    if (!before.length || !after.length) throw Error("The reviewed split point is invalid")

    const retained = clause.copy(Fragment.fromArray(before))
    const origins: ClauseOrigin[] = [
      ...readClauseOrigins(clause.attrs.origins),
      { operation: "split", clause: id, heading: title, source: point.source, sourceHeading: clause.attrs.title },
    ]
    const added = clause.type.create({ id, title, origins, parent: entry.parent }, Fragment.fromArray(after))
    closeHistory(tr).setMeta(structureChange, true)
    tr.replaceWith(position, position + clause.nodeSize, retained)
    tr.insert(tr.mapping.map(insertAt), added)
    normaliseContractMarkup(tr, documentClauseOutline(tr.doc)!)
    const inserted = clauseStart(tr.doc, id)
    if (inserted === undefined) throw Error("The new clause is missing")
    tr.setSelection(TextSelection.create(tr.doc, inserted)).scrollIntoView()
    return true
  })
}

type ClauseMergePair = { first: ProseMirrorNode; second: ProseMirrorNode }

export function adjacentClauses(editor: Editor): ClauseMergePair | undefined {
  const { doc, selection } = editor.state
  const head = selection.$head
  if (!editor.isEditable || !selection.empty || head.depth < 1) return
  const first = doc.child(head.index(0))
  const outline = documentClauseOutline(doc)
  const next = outline?.get(first.attrs.id)?.next
  const sibling = next && outline?.get(next)
  if (sibling) return { first, second: doc.child(sibling.start) }
}

/** Counts marked passages, however many formatted runs each of them holds. */
function countDependencies(doc: ProseMirrorNode, target: ClauseId, except?: ClauseId) {
  let count = 0
  doc.forEach(clause => {
    if (clause.attrs.id === except) return
    clause.descendants(node => {
      if (!node.isTextblock) return
      let previous: readonly ProseMirrorMark[] = []
      node.forEach(child => {
        const marks = child.marks.filter(mark => mark.type.name === dependencyMark && mark.attrs.target === target)
        count += marks.filter(mark => !mark.isInSet(previous)).length
        // An insertion inside a passage does not divide it.
        if (marks.length || child.isText) previous = marks
      })
      return false
    })
  })
  return count
}

export function clauseMergeLinks(doc: ProseMirrorNode, removed: ClauseId, retained?: ClauseId) {
  let direct = 0
  let definedTerms = 0
  doc.descendants(node => {
    const target = node.attrs.target
    if (node.type.name !== "reference" || !isTarget(target) || targetClause(target) !== removed) return
    if (target === removed) direct++
    else definedTerms++
  })
  // Wording of the retained clause stops depending on another clause once both are one.
  return { direct: direct + countDependencies(doc, removed, retained), definedTerms }
}

export function mergeClausesInEditor(editor: Editor, pair: ClauseMergePair, links: ReturnType<typeof clauseMergeLinks>,
  redirect: boolean) {
  if (!editor.isEditable) return false
  return editor.commands.command(({ state, tr }) => {
    const outline = documentClauseOutline(state.doc)
    const retained = pair.first.attrs.id as ClauseId
    const removed = pair.second.attrs.id as ClauseId
    const first = outline?.get(retained)
    const second = outline?.get(removed)
    const start = clauseStart(state.doc, retained)
    if (!first || !second || first.next !== removed || start === undefined ||
      !state.doc.child(first.start).eq(pair.first) || !state.doc.child(second.start).eq(pair.second)) return false
    const currentLinks = clauseMergeLinks(state.doc, removed, retained)
    if (currentLinks.direct !== links.direct || currentLinks.definedTerms !== links.definedTerms) return false

    const position = state.doc.resolve(start).before(1)
    const boundary = position + 1 + pair.first.content.size
    const origins = readClauseOrigins([
      ...readClauseOrigins(pair.first.attrs.origins),
      ...readClauseOrigins(pair.second.attrs.origins),
      { operation: "merge", clause: retained, heading: pair.first.attrs.title, source: removed, sourceHeading: pair.second.attrs.title },
    ])
    const combined = pair.first.type.create({ ...pair.first.attrs, origins }, pair.first.content.append(pair.second.content))
    closeHistory(tr).setMeta(structureChange, true)
    const removedPosition = branchEndPosition(state.doc, second.start)
    tr.delete(removedPosition, removedPosition + pair.second.nodeSize)
    tr.replaceWith(position, position + pair.first.nodeSize, combined)
    tr.doc.forEach((node, at) => {
      if (node.attrs.parent === removed) tr.setNodeAttribute(at, "parent", retained)
    })
    tr.doc.descendants((node, at, parent) => {
      if (redirect && node.type.name === "reference" && node.attrs.target === removed) tr.setNodeAttribute(at, "target", retained)
      if (!parent?.isTextblock) return
      for (const mark of node.marks) {
        if (mark.type.name !== dependencyMark || mark.attrs.target !== removed) continue
        const inside = clauseAt(tr.doc.resolve(at)) === retained
        if (!inside && !redirect) continue
        tr.removeMark(at, at + node.nodeSize, mark)
        if (!inside) tr.addMark(at, at + node.nodeSize, mark.type.create({ ...mark.attrs, target: retained }))
      }
    })
    normaliseContractMarkup(tr, documentClauseOutline(tr.doc)!)
    tr.setSelection(Selection.near(tr.doc.resolve(boundary))).scrollIntoView()
    return true
  })
}

export function renameClauseInEditor(editor: Editor, id: ClauseId, value: string) {
  return editor.commands.command(({ state, tr }) => {
    const title = readTitle(value)
    const start = clauseStart(state.doc, id)
    if (!title || start === undefined) return false
    const position = state.doc.resolve(start).before(1)
    const clause = state.doc.nodeAt(position)
    if (!clause) return false
    if (clause.attrs.title === title) return true
    const original = readTitle(clause.attrs.originalTitle) ?? readTitle(clause.attrs.title)
    closeHistory(tr)
    tr.setNodeAttribute(position, "title", title)
    tr.setNodeAttribute(position, "originalTitle", original === title ? null : original)
    return true
  })
}

export function removeClause(draft: OrderedDraft, id: ClauseId): OrderedDraft | undefined {
  const removed = clauseOutline(draft).get(id)
  if (draft.order.length <= 1 || !removed) return
  const bodies = { ...draft.clauses }
  delete bodies[id]
  for (const child of draft.order.slice(removed.start + 1, removed.end)) {
    if (bodies[child].attrs?.parent === id) bodies[child] = clauseWithParent(bodies[child], removed.parent)
  }
  return { order: draft.order.filter(clause => clause !== id), clauses: bodies }
}

export function removeClauseInEditor(editor: Editor, id: ClauseId) {
  return editor.commands.command(({ state, tr }) => {
    const current = draftFromEditor(state.doc)
    const next = removeClause(current, id)
    if (!next) return false
    const index = Math.min(current.order.indexOf(id), next.order.length - 1)
    const replacement = state.schema.nodeFromJSON(editorDocument(next))
    closeHistory(tr).setMeta(structureChange, true)
    tr.replaceWith(0, state.doc.content.size, replacement.content)
    const start = clauseStart(tr.doc, next.order[index])
    if (start === undefined) throw Error("Next clause is missing")
    tr.setSelection(TextSelection.create(tr.doc, start))
    return true
  })
}

export function moveClauseInEditor(editor: Editor, id: ClauseId, direction: -1 | 1) {
  return reorganiseClauseInEditor(editor, id, draft => moveClause(draft, id, direction))
}

export function changeClauseDepthInEditor(editor: Editor, id: ClauseId, direction: -1 | 1) {
  return reorganiseClauseInEditor(editor, id, draft => changeClauseDepth(draft, id, direction))
}

export function applyClauseMove(editor: Editor, id: ClauseId, source: ProseMirrorNode, proposed: OrderedDraft) {
  if (editor.state.doc !== source) return false
  return reorganiseClauseInEditor(editor, id, () => proposed)
}

function reorganiseClauseInEditor(editor: Editor, id: ClauseId, change: (draft: OrderedDraft) => OrderedDraft | undefined) {
  return editor.commands.command(({ state, tr }) => {
    const next = change(draftFromEditor(state.doc))
    if (!next) return false
    const oldStart = clauseStart(state.doc, id)
    if (oldStart === undefined) return false
    const offset = clauseAt(state.selection.$head) === id ? state.selection.head - oldStart : 0
    const replacement = state.schema.nodeFromJSON(editorDocument(next))
    closeHistory(tr).setMeta(structureChange, true)
    tr.replaceWith(0, state.doc.content.size, replacement.content)
    const start = clauseStart(tr.doc, id)
    if (start === undefined) return false
    tr.setSelection(TextSelection.create(tr.doc, start + offset))
    return true
  })
}

export function clauseAt(position: ResolvedPos): ClauseId | undefined {
  for (let depth = position.depth; depth > 0; depth--) {
    const node = position.node(depth)
    if (node.type.name === "clause" && isClauseId(node.attrs.id)) return node.attrs.id
  }
}

export function clauseStart(document: ProseMirrorNode, id: ClauseId) {
  let start: number | undefined
  document.forEach((node, offset) => {
    if (node.attrs.id === id) start = Selection.findFrom(document.resolve(offset + 1), 1, true)?.from
  })
  return start
}

export function insertClauseDefinition(editor: Editor, id: ClauseId, termInput: string, meaningInput: string) {
  const term = referenceWording(termInput)
  const meaning = noteText(meaningInput)
  if (!editor.isEditable || !term || !meaning || !isAddedId(id)) return false
  return editor.commands.command(({ state, tr }) => {
    const { selection } = state
    const outline = documentClauseOutline(state.doc)
    const source = clauseAt(selection.$from)
    const entry = source && outline?.get(source)
    if (!entry || outline?.has(id) || clauseParagraphEnd(selection) === undefined) return false
    const position = selection.from
    const end = branchEndPosition(state.doc, entry.end)
    const { clause, reference, paragraph } = state.schema.nodes
    const explanation = meaning.split("\n").map(line => paragraph.create(null, line ? state.schema.text(line) : undefined))
    const definition = clause.create({ id, title: term, parent: entry.parent }, explanation)
    closeHistory(tr).setMeta(structureChange, true)
    tr.insert(end, definition)
    const extended = documentClauseOutline(tr.doc)!
    const link = reference.create(referenceAttributes(id, extended, term, "definition"))
    tr.insert(position, link)
    normaliseContractMarkup(tr, extended)
    tr.setSelection(TextSelection.create(tr.doc, position + link.nodeSize)).scrollIntoView()
    return true
  })
}

export function appendDraftingWording(editor: Editor, expected: ProseMirrorNode, input: unknown): "inserted" | "invalid" | "changed" {
  const text = noteText(input)
  if (!text) return "invalid"
  try { exportText(text) } catch { return "invalid" }
  if (!editor.isEditable || !isClauseId(expected.attrs.id)) return "changed"
  const inserted = editor.commands.command(({ state, tr }) => {
    const start = clauseStart(state.doc, expected.attrs.id)
    if (start === undefined) return false
    const resolved = state.doc.resolve(start)
    if (!resolved.node(1).eq(expected)) return false
    const end = resolved.end(1)
    const paragraphs = text.split(/\r\n?|\n/).map(line =>
      state.schema.nodes.paragraph.create(null, line ? state.schema.text(line) : undefined))
    const cursor = end + paragraphs.reduce((size, node) => size + node.nodeSize, 0) - 1
    closeHistory(tr).insert(end, paragraphs)
    tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView()
    return true
  })
  return inserted ? "inserted" : "changed"
}

export function clauseParagraphEnd(selection: Selection) {
  const { $from, empty } = selection
  return empty && $from.depth === 2 && $from.parent.type.name === "paragraph" &&
    $from.node(1).type.name === "clause" ? $from.after() : undefined
}

export function pageBreakInsertionPoint(selection: Selection) {
  const position = clauseParagraphEnd(selection)
  return position !== undefined && selection.$from.doc.nodeAt(position)?.type.name !== "pageBreak" ? position : undefined
}

export function insertContractPageBreak(editor: Editor) {
  if (!editor.isEditable) return false
  return editor.commands.command(({ state, tr }) => {
    const position = pageBreakInsertionPoint(state.selection)
    if (position === undefined) return false
    const breakNode = state.schema.nodes.pageBreak.create()
    const block = state.doc.nodeAt(position)
    closeHistory(tr).insert(position, block ? breakNode : [breakNode, state.schema.nodes.paragraph.create()])
    const cursor = Selection.findFrom(tr.doc.resolve(position + breakNode.nodeSize), 1, true)
    if (cursor) tr.setSelection(cursor).scrollIntoView()
    return true
  })
}

const PageBreak = Node.create({
  name: "pageBreak",
  atom: true,
  parseHTML: () => [{ tag: "[data-manual-page-break]" }],
  renderHTML: () => ["div", { "data-manual-page-break": "", role: "separator", "aria-label": "Page break" },
    ["span", {}, "Page break"]],
})

const Dependency = Mark.create({
  name: dependencyMark,
  inclusive: false,
  // The same words can depend on several clauses.
  excludes: "",
  addAttributes: () => ({ target: { default: null }, relationship: { default: "cross-reference" } }),
  parseHTML: () => [{
    tag: "span[data-dependency]",
    getAttrs: node => {
      const target = node.getAttribute("data-dependency")
      return isClauseId(target) ? { target, relationship: referenceRelationship(node.getAttribute("data-dependency-relationship")) } : false
    },
  }],
  renderHTML: ({ mark }) => ["span", {
    class: "dependent-wording", "data-dependency": mark.attrs.target, "data-dependency-relationship": mark.attrs.relationship,
  }, 0],
})

export const extensions = [
  Node.create({ name: "doc", topNode: true, content: "clause+" }),
  Clause,
  PageBreak,
  Footnote,
  TextVariable,
  Dependency,
  ...contractTableExtensions,
  StarterKit.configure({
    document: false,
    blockquote: false, codeBlock: false,
    bulletList: { keepMarks: true }, orderedList: { keepMarks: true },
    heading: false, horizontalRule: false, link: false, trailingNode: false,
  }),
  Node.create({
    name: "reference",
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes: () => ({ target: { default: null }, wording: { default: null }, relationship: { default: null }, label: { default: null }, unresolved: { default: false } }),
    parseHTML: () => [{
      tag: "button[data-reference]",
      getAttrs: node => {
        const target = node.getAttribute("data-reference")
        return isTarget(target) ? referenceSource(target, node.getAttribute("data-reference-wording"), node.getAttribute("data-reference-relationship")) : false
      },
    }],
    renderHTML: ({ node }) => {
      const target = node.attrs.target
      if (!isTarget(target)) return ["span", {}, "Unresolved reference"]
      return ["button", {
        type: "button", "data-reference": target, class: "inline-reference",
        "data-reference-wording": referenceWording(node.attrs.wording),
        "data-reference-relationship": referenceRelationship(node.attrs.relationship),
        "data-unresolved": node.attrs.unresolved ? "true" : undefined,
        contenteditable: "false",
      }, node.attrs.label ?? referenceText(target, initialOrder, node.attrs.wording)]
    },
  }),
]

const schema = getSchema(extensions)

function noteSelectionQuote(from: ResolvedPos, to: ResolvedPos) {
  if (from.pos === to.pos || !from.sameParent(to) || from.parent.type.name !== "paragraph") return null
  let containsOtherContent = false
  from.parent.nodesBetween(from.parentOffset, to.parentOffset, node => {
    if (!node.isText) containsOtherContent = true
    return false
  })
  const quote = from.parent.textBetween(from.parentOffset, to.parentOffset)
  return containsOtherContent || !quote.trim() ? null : quote
}

export function selectionForNote(selection: Selection) {
  const { $from, $to } = selection
  const clause = clauseAt($from)
  if (!clause || clauseAt($to) !== clause) return null
  const start = $from.start(1)
  const range = { from: $from.pos - start, to: $to.pos - start }
  return validClauseNoteRange(range) && noteSelectionQuote($from, $to) ? { clause, ...range } : null
}

function resolveClauseNoteSelection(draft: OrderedDraft, clause: ClauseId, range: ClauseNoteRange) {
  if (!validClauseNoteRange(range) || !draft.order.includes(clause)) return null
  const doc = schema.nodeFromJSON(editorDocument({ order: [clause], clauses: { [clause]: clauseWithParent(draft.clauses[clause], null) } as Draft }))
  if (range.to >= doc.content.size - 1) return null
  const from = doc.resolve(range.from + 1)
  const to = doc.resolve(range.to + 1)
  const quote = noteSelectionQuote(from, to)
  return quote ? { from, to, quote } : null
}

export function readClauseNoteSelection(draft: OrderedDraft, clause: ClauseId, range: ClauseNoteRange) {
  const resolved = resolveClauseNoteSelection(draft, clause, range)
  return resolved ? { ...range, quote: resolved.quote } : null
}

export function readClauseProposalPassage(draft: OrderedDraft, clause: ClauseId, range: ClauseNoteRange) {
  const resolved = resolveClauseNoteSelection(draft, clause, range)
  if (!resolved) return null
  const { from, to, quote } = resolved
  const numbering = clauseOutline(draft)
  return {
    quote,
    before: excerpt(from.parent.cut(0, from.parentOffset).toJSON(), numbering),
    after: excerpt(to.parent.cut(to.parentOffset).toJSON(), numbering),
  }
}

export type ClauseProposalEdit = ClauseNoteRange & {
  number: number
  clause: ClauseId
  baseClause: JSONContent
  original: string
  replacement: string
}

type ProposalPreview =
  | { status: "ready"; draft: OrderedDraft; numbers: number[] }
  | { status: "invalid" }
  | { status: "conflict"; changed: number[]; overlapping: number[] }

export function previewClauseProposalEdits(current: OrderedDraft, proposals: ClauseProposalEdit[]): ProposalPreview {
  const numbers = proposals.map(proposal => proposal.number).sort((a, b) => a - b)
  if (!numbers.length || new Set(numbers).size !== numbers.length) return { status: "invalid" }

  const doc = schema.nodeFromJSON(editorDocument(current))
  const clauses = new Map<ClauseId, { start: number; size: number }>()
  doc.forEach((node, offset) => clauses.set(node.attrs.id, { start: offset + 1, size: node.nodeSize }))
  const edits: { from: number; to: number; number: number; replacement: string }[] = []
  const changed: number[] = []
  for (const proposal of proposals) {
    const { clause, baseClause, original, number } = proposal
    const node = clauses.get(clause)
    const replacement = proposalReplacement(proposal.replacement)
    if (!node || !validClauseNoteRange(proposal) || proposal.to >= node.size - 1 || !replacement || replacement === original ||
      JSON.stringify(clauseWithParent(current.clauses[clause], null)) !== JSON.stringify(clauseWithParent(baseClause, null))) {
      changed.push(number)
      continue
    }
    const from = node.start + proposal.from
    const to = node.start + proposal.to
    if (noteSelectionQuote(doc.resolve(from), doc.resolve(to)) !== original) {
      changed.push(number)
      continue
    }
    edits.push({ from, to, number, replacement })
  }

  edits.sort((a, b) => a.from - b.from)
  const overlapping = new Set<number>()
  let furthest = edits[0]
  for (const edit of edits.slice(1)) {
    if (furthest.to > edit.from) {
      overlapping.add(furthest.number)
      overlapping.add(edit.number)
    }
    if (edit.to > furthest.to) furthest = edit
  }
  if (changed.length || overlapping.size) return {
    status: "conflict",
    changed: changed.sort((a, b) => a - b),
    overlapping: [...overlapping].sort((a, b) => a - b),
  }

  const transaction = EditorState.create({ doc }).tr
  for (const { from, to, replacement } of edits.reverse()) transaction.insertText(replacement, from, to)
  transaction.doc.check()
  return { status: "ready", draft: draftFromEditor(transaction.doc), numbers }
}

export const storageKey = "crossclause:local-editor:services-agreement:v1"

export function readDraft(value: string | null): OrderedDraft {
  if (value === null) return { order: initialOrder, clauses: sample }
  const parsed = JSON.parse(value) as { version: number; clauses: Draft; order?: ClauseId[] }
  if (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3) throw Error("Unsupported draft format")
  const order = parsed.version === 1 ? initialOrder : parsed.order
  if (!validOrder(order) || (parsed.version !== 3 && (
    order.length !== initialOrder.length || !initialOrder.every(id => order.includes(id))
  ))) throw Error("Invalid clause order")
  for (const id of order) {
    const body = parsed.clauses[id]
    if (body?.type !== "doc" || !Array.isArray(body.content) || (isAddedId(id) && !readTitle(body.attrs?.title))) {
      throw Error("Invalid clause document")
    }
  }
  if (!draftClauseOutline({ order, clauses: parsed.clauses })) throw Error("Invalid clause hierarchy")
  const node = schema.nodeFromJSON(editorDocument({ order, clauses: parsed.clauses }))
  node.check()
  if (!validListDepth(node)) throw Error("Contract lists are nested too deeply")
  if (!validContractTables(node)) throw Error("Unsupported contract table")
  node.descendants(child => {
    if (child.type.name === "reference" && !isTarget(child.attrs.target)) throw Error("Invalid target")
    if (child.marks.some(mark => mark.type.name === dependencyMark && !isClauseId(mark.attrs.target))) throw Error("Invalid target")
  })
  textVariables(node)
  return draftFromEditor(node)
}

export function referenceRelationships(content: JSONContent) {
  const targets = new Map<Target, Set<ReferenceRelationship>>()
  function visit(node: JSONContent) {
    if (node.type === "reference" && isTarget(node.attrs?.target)) {
      const target = node.attrs.target
      const relationships = targets.get(target) ?? new Set<ReferenceRelationship>()
      relationships.add(referenceRelationship(node.attrs.relationship))
      targets.set(target, relationships)
    }
    node.content?.forEach(visit)
  }
  visit(content)
  return targets
}

export function references(content: JSONContent): Target[] {
  return [...referenceRelationships(content).keys()]
}

export function contractParagraphs(content: JSONContent): JSONContent[] {
  return content.type === "paragraph" ? [content] : (content.content ?? []).flatMap(contractParagraphs)
}

export function excerpt(content: JSONContent, order: ClauseNumbering): string {
  return contractParagraphs(content).map(block => (block.content ?? []).map(node => {
    if (node.type === "reference" && isTarget(node.attrs?.target)) {
      return referenceText(node.attrs.target, order, node.attrs.wording)
    }
    if (node.type === "footnote") return ` [${noteText(node.attrs?.text) ?? "Footnote"}]`
    if (node.type === "textVariable") return readTextVariable(node.attrs)?.value ?? ""
    return node.type === "hardBreak" ? " " : node.text ?? ""
  }).join("")).join(" ")
}

export const sampleAgreement = {
  title: "Services Agreement",
  supplier: "Northbank Studio Ltd",
  client: "Alder Works Ltd",
  draftFilename: "services-agreement-draft.docx",
}

const exportMarks = ["bold", "italic", "strike", "underline", "code"] as const
type ExportMark = typeof exportMarks[number]

export type ClientInline =
  | { kind: "text"; text: string; marks: ExportMark[] }
  | { kind: "break" }
  | { kind: "reference"; label: string; target?: ClauseId }
  | { kind: "footnote"; text: string }

export type ClientList = { kind: "bulletList"; items: ClientBlock[][] } |
  { kind: "orderedList"; start: number; type: ListNumberingType; items: ClientBlock[][] }
type ClientParagraph = { kind: "paragraph"; content: ClientInline[] }
export type ClientTable = { kind: "table"; rows: { header: boolean; paragraphs: ClientParagraph[] }[][] }
export type ClientBlock = ClientParagraph | ClientList | ClientTable | { kind: "page-break" }

export type ClientDraft = {
  title: string
  supplier: string
  client: string
  clauses: { id: ClauseId; heading: string; depth?: number; blocks: ClientBlock[] }[]
}

function exportText(text: string) {
  // Reject malformed XML text before asking the packer to write a file.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text)) {
    throw Error("Contract text contains a character that cannot be exported to Word")
  }
  return text
}

function clientInline(node: JSONContent, order: ClauseNumbering): ClientInline {
  if (node.type === "hardBreak") return { kind: "break" }
  if (node.type === "footnote") {
    const text = noteText(node.attrs?.text)
    if (!text) throw Error("Invalid footnote")
    return { kind: "footnote", text: exportText(text) }
  }
  if (node.type === "reference" && isTarget(node.attrs?.target)) {
    const target = targetClause(node.attrs.target)
    return {
      kind: "reference",
      label: referenceText(node.attrs.target, order, node.attrs.wording),
      target: clauseNumber(target, order) === undefined ? undefined : target,
    }
  }
  const text = node.type === "textVariable" ? readTextVariable(node.attrs)?.value : node.type === "text" ? node.text : undefined
  if (typeof text === "string") {
    const marks = (node.marks ?? []).filter(mark => mark.type !== dependencyMark).map(mark => {
      const match = exportMarks.find(supported => supported === mark.type)
      if (!match) throw Error("Unsupported contract formatting")
      return match
    })
    return { kind: "text", text: exportText(text), marks }
  }
  throw Error("Unsupported contract content")
}

function clientParagraph(node: JSONContent, order: ClauseNumbering): ClientParagraph {
  if (node.type !== "paragraph") throw Error("Unsupported contract paragraph")
  return { kind: "paragraph", content: (node.content ?? []).map(inline => clientInline(inline, order)) }
}

function clientBlock(node: JSONContent, order: ClauseNumbering): ClientBlock {
  if (node.type === "paragraph") return clientParagraph(node, order)
  if (node.type === "pageBreak") return { kind: "page-break" }
  if (node.type === "table") {
    return { kind: "table", rows: (node.content ?? []).map(row => (row.content ?? []).map(cell => ({
      header: cell.type === "tableHeader", paragraphs: (cell.content ?? []).map(paragraph => clientParagraph(paragraph, order)),
    }))) }
  }
  if (node.type !== "bulletList" && node.type !== "orderedList") throw Error("Unsupported contract block")
  const items = (node.content ?? []).map(item => (item.content ?? []).map(block => clientBlock(block, order)))
  return node.type === "bulletList"
    ? { kind: node.type, items }
    : { kind: node.type, items, ...listNumbering(node) }
}

export function clientDraftFromEditor(
  draft: OrderedDraft,
  agreement: Pick<ClientDraft, "title" | "supplier" | "client">,
): ClientDraft {
  if (!validOrder(draft.order)) throw Error("Invalid clause order")
  const outline = clauseOutline(draft)
  return {
    title: exportText(agreement.title),
    supplier: exportText(agreement.supplier),
    client: exportText(agreement.client),
    clauses: [...outline.values()].map(({ id, number, depth }) => {
      const body = draft.clauses[id]
      if (body?.type !== "doc" || !body.content?.length) throw Error("Invalid clause body")
      return {
        id,
        heading: exportText(`${number}. ${targetTitle(id, draft.clauses)}`),
        ...(depth > 0 && { depth }), blocks: body.content.map(node => clientBlock(node, outline)),
      }
    }),
  }
}
