// SPDX-License-Identifier: AGPL-3.0-only
import { contractTableExtensions, validContractTables } from "./contract-tables.ts"
import { getSchema, Node, type Editor, type JSONContent } from "@tiptap/core"
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history"
import { Fragment, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model"
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@tiptap/pm/state"
import StarterKit from "@tiptap/starter-kit"
import { noteText, validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"
import { Footnote } from "./document-footnotes.ts"
import { readTextVariable, textVariables, TextVariable } from "./text-variables.ts"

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

export function targetLabel(target: Target, order: readonly ClauseId[]) {
  const index = order.indexOf(targetClause(target))
  if (index < 0) return "Unresolved reference"
  return isClauseId(target) ? "Clause " + (index + 1) : "Defined term"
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

function referenceAttributes(target: Target, order: readonly ClauseId[], value: unknown, relation?: unknown) {
  const source = referenceSource(target, value, relation)
  const unresolved = !order.includes(targetClause(target))
  const label = unresolved ? "Unresolved reference" : source.wording ?? (isClauseId(target) ? targetLabel(target, order) : "Business Day")
  return { ...source, label, unresolved }
}

export function referenceText(target: Target, order: readonly ClauseId[], wording?: unknown) {
  return referenceAttributes(target, order, wording).label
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

function projectInline(node: JSONContent, order?: readonly ClauseId[], nextFootnote?: () => number): JSONContent {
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
  function remap(node: JSONContent): JSONContent {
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
    const { origins: _origins, ...attrs } = original.attrs ?? {}
    const body: JSONContent = { ...original, attrs: { ...attrs, title: targetTitle(id, draft.clauses) } }
    return [anchor(id), body]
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
    origins: { default: null, rendered: false } }),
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
    return ["section", { class: "clause", "data-clause": node.attrs.id },
      ["h3", { contenteditable: "false", "data-clause-title": title }, ["span", {}, (node.attrs.number ?? "") + "."], " " + title],
      ["div", { class: "clause-body" }, 0],
    ]
  },
  addProseMirrorPlugins: () => [new Plugin({
    filterTransaction: (transaction, state) => {
      if (!transaction.docChanged) return true
      const next = documentOrder(transaction.doc)
      if (!next || !validListDepth(transaction.doc) || !validContractTables(transaction.doc)) return false
      if (transaction.getMeta(structureChange) || isHistoryTransaction(transaction)) return true
      const before = documentOrder(state.doc)
      // Only a structural command or its history may create or remove an anchor.
      return before?.length === next.length && before.every(id => next.includes(id))
    },
    appendTransaction: (transactions, _, state) => {
      if (!transactions.some(transaction => transaction.docChanged)) return
      const order = documentOrder(state.doc)
      if (!order) return
      const { tr } = state
      normaliseContractMarkup(tr, order)
      if (transactions.some(transaction => transaction.getMeta(structureChange))) return closeHistory(tr)
      return tr.docChanged ? tr : undefined
    },
  })],
})

function normaliseContractMarkup(tr: Transaction, order: ClauseId[]) {
  let footnote = 0
  tr.doc.descendants((node, pos, _parent, index) => {
    if (node.type.name === "clause" && node.attrs.number !== index + 1) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, number: index + 1 })
    }
    if (node.type.name === "reference" && isTarget(node.attrs.target)) {
      const attrs = referenceAttributes(node.attrs.target, order, node.attrs.wording, node.attrs.relationship)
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
  let footnote = 0
  const nextFootnote = () => ++footnote
  return { type: "doc", content: draft.order.map((id, index) => {
    const body = draft.clauses[id]
    const origins = readClauseOrigins(body.attrs?.origins)
    return {
      type: "clause", attrs: {
        id, number: index + 1, title: targetTitle(id, draft.clauses),
        originalTitle: readTitle(body.attrs?.originalTitle),
        ...(origins.length ? { origins } : {}),
      },
      content: projectInline(body, draft.order, nextFootnote).content,
    }
  }) }
}

export function draftFromEditor(document: ProseMirrorNode): OrderedDraft {
  const order = documentOrder(document)
  if (!order) throw Error("Invalid clause structure")
  const bodies = Object.fromEntries(order.map((id, index) => {
    const node = document.child(index)
    const body = projectInline({ type: "doc", content: node.toJSON().content })
    const fallback = fixtureTitles.get(id as FixtureId)
    const title = readTitle(node.attrs.title) ?? fallback
    const original = readTitle(node.attrs.originalTitle)
    if (title && title !== fallback) body.attrs = { title }
    if (original && original !== title) body.attrs = { ...body.attrs, originalTitle: original }
    const origins = readClauseOrigins(node.attrs.origins)
    if (origins.length) body.attrs = { ...body.attrs, origins }
    return [id, body]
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
  const order = [...draft.order]
  const current = order.indexOf(id)
  const destination = current + direction
  if (current < 0 || destination < 0 || destination >= order.length) return
  const neighbour = order[destination]
  order[destination] = id
  order[current] = neighbour
  return { ...draft, order }
}

export function addClause(draft: OrderedDraft, after: ClauseId, id: ClauseId, value: string): OrderedDraft | undefined {
  const title = readTitle(value)
  const index = draft.order.indexOf(after)
  if (!title || !isAddedId(id) || index < 0 || draft.order.includes(id)) return
  const order = [...draft.order]
  order.splice(index + 1, 0, id)
  const body: JSONContent = { type: "doc", attrs: { title }, content: [{ type: "paragraph" }] }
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
  return { point, document, links, definedTerms }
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
    const order = documentOrder(state.doc)
    const start = clauseStart(state.doc, point.source)
    if (!order || start === undefined || order.includes(id)) return false
    const position = state.doc.resolve(start).before(1)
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
    const added = clause.type.create({ id, title, origins }, Fragment.fromArray(after))
    closeHistory(tr).setMeta(structureChange, true)
    order.splice(order.indexOf(point.source) + 1, 0, id)
    tr.replaceWith(position, position + clause.nodeSize, [retained, added])
    normaliseContractMarkup(tr, order)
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
  const index = head.index(0)
  if (index + 1 >= doc.childCount) return
  return { first: doc.child(index), second: doc.child(index + 1) }
}

export function clauseMergeLinks(doc: ProseMirrorNode, removed: ClauseId) {
  let direct = 0
  let definedTerms = 0
  doc.descendants(node => {
    const target = node.attrs.target
    if (node.type.name !== "reference" || !isTarget(target) || targetClause(target) !== removed) return
    if (target === removed) direct++
    else definedTerms++
  })
  return { direct, definedTerms }
}

export function mergeClausesInEditor(editor: Editor, pair: ClauseMergePair, links: ReturnType<typeof clauseMergeLinks>,
  redirect: boolean) {
  if (!editor.isEditable) return false
  return editor.commands.command(({ state, tr }) => {
    const order = documentOrder(state.doc)
    const retained = pair.first.attrs.id as ClauseId
    const removed = pair.second.attrs.id as ClauseId
    const index = order?.indexOf(retained) ?? -1
    const start = clauseStart(state.doc, retained)
    if (!order || index < 0 || order[index + 1] !== removed || start === undefined ||
      !state.doc.child(index).eq(pair.first) || !state.doc.child(index + 1).eq(pair.second)) return false
    const currentLinks = clauseMergeLinks(state.doc, removed)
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
    tr.replaceWith(position, position + pair.first.nodeSize + pair.second.nodeSize, combined)
    order.splice(index + 1, 1)
    if (redirect) tr.doc.descendants((node, at) => {
      if (node.type.name !== "reference" || node.attrs.target !== removed) return
      tr.setNodeMarkup(at, undefined, referenceAttributes(retained, order, node.attrs.wording, node.attrs.relationship))
    })
    normaliseContractMarkup(tr, order)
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
  if (draft.order.length <= 1 || !draft.order.includes(id)) return
  const bodies = { ...draft.clauses }
  delete bodies[id]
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
  return editor.commands.command(({ state, tr }) => {
    const next = moveClause(draftFromEditor(state.doc), id, direction)
    if (!next) return false
    const oldStart = clauseStart(state.doc, id)
    if (oldStart === undefined) return false
    const offset = clauseAt(state.selection.$head) === id ? state.selection.head - oldStart : 0
    const replacement = state.schema.nodeFromJSON(editorDocument(next))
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
    const order = documentOrder(state.doc)
    const source = clauseAt(selection.$from)
    if (!order || !source || order.includes(id) || clauseParagraphEnd(selection) === undefined) return false
    const position = selection.from
    const end = selection.$from.after(1)
    const { clause, reference, paragraph } = state.schema.nodes
    const explanation = meaning.split("\n").map(line => paragraph.create(null, line ? state.schema.text(line) : undefined))
    const definition = clause.create({ id, title: term }, explanation)
    order.splice(order.indexOf(source) + 1, 0, id)
    const link = reference.create(referenceAttributes(id, order, term, "definition"))

    closeHistory(tr).setMeta(structureChange, true)
    tr.insert(end, definition)
    tr.insert(position, link)
    normaliseContractMarkup(tr, order)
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

export const extensions = [
  Node.create({ name: "doc", topNode: true, content: "clause+" }),
  Clause,
  PageBreak,
  Footnote,
  TextVariable,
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

export function readClauseNoteSelection(draft: OrderedDraft, clause: ClauseId, range: ClauseNoteRange) {
  if (!validClauseNoteRange(range) || !draft.order.includes(clause)) return null
  const doc = schema.nodeFromJSON(editorDocument({ order: [clause], clauses: draft.clauses }))
  if (range.to >= doc.content.size - 1) return null
  const quote = noteSelectionQuote(doc.resolve(range.from + 1), doc.resolve(range.to + 1))
  return quote ? { ...range, quote } : null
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
  const node = schema.nodeFromJSON(editorDocument({ order, clauses: parsed.clauses }))
  node.check()
  if (!validListDepth(node)) throw Error("Contract lists are nested too deeply")
  if (!validContractTables(node)) throw Error("Unsupported contract table")
  node.descendants(child => {
    if (child.type.name === "reference" && !isTarget(child.attrs.target)) throw Error("Invalid target")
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

export function excerpt(content: JSONContent, order: readonly ClauseId[]): string {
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
  clauses: { id: ClauseId; heading: string; blocks: ClientBlock[] }[]
}

function exportText(text: string) {
  // Reject malformed XML text before asking the packer to write a file.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text)) {
    throw Error("Contract text contains a character that cannot be exported to Word")
  }
  return text
}

function clientInline(node: JSONContent, order: readonly ClauseId[]): ClientInline {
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
      target: order.includes(target) ? target : undefined,
    }
  }
  const text = node.type === "textVariable" ? readTextVariable(node.attrs)?.value : node.type === "text" ? node.text : undefined
  if (typeof text === "string") {
    const marks = (node.marks ?? []).map(mark => {
      const match = exportMarks.find(supported => supported === mark.type)
      if (!match) throw Error("Unsupported contract formatting")
      return match
    })
    return { kind: "text", text: exportText(text), marks }
  }
  throw Error("Unsupported contract content")
}

function clientParagraph(node: JSONContent, order: readonly ClauseId[]): ClientParagraph {
  if (node.type !== "paragraph") throw Error("Unsupported contract paragraph")
  return { kind: "paragraph", content: (node.content ?? []).map(inline => clientInline(inline, order)) }
}

function clientBlock(node: JSONContent, order: readonly ClauseId[]): ClientBlock {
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
  return {
    title: exportText(agreement.title),
    supplier: exportText(agreement.supplier),
    client: exportText(agreement.client),
    clauses: draft.order.map((id, index) => {
      const body = draft.clauses[id]
      if (body?.type !== "doc" || !body.content?.length) throw Error("Invalid clause body")
      return {
        id,
        heading: exportText((index + 1) + ". " + targetTitle(id, draft.clauses)),
        blocks: body.content.map(node => clientBlock(node, draft.order)),
      }
    }),
  }
}
