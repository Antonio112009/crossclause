// SPDX-License-Identifier: AGPL-3.0-only
import { getSchema, Node, type Editor, type JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model"
import { Plugin, TextSelection } from "@tiptap/pm/state"
import StarterKit from "@tiptap/starter-kit"

export const clauses = [
  { id: "definitions", title: "Definitions" },
  { id: "services", title: "Scope of services" },
  { id: "acceptance", title: "Delivery and acceptance" },
  { id: "payment", title: "Fees and payment" },
  { id: "confidentiality", title: "Confidentiality" },
  { id: "termination", title: "Term and termination" },
] as const

export type ClauseId = typeof clauses[number]["id"]
export type Target = ClauseId | "business-day"
export type Draft = Record<ClauseId, JSONContent>
export type OrderedDraft = { order: ClauseId[]; clauses: Draft }
export const initialOrder = clauses.map(clause => clause.id)

export const targets = {
  ...Object.fromEntries(clauses.map(({ id, title }) => [id, {
    title, clause: id,
  }])),
  "business-day": { title: "Business Day", clause: "definitions" },
} as Record<Target, { title: string; clause: ClauseId }>

export function targetLabel(target: Target, order: readonly ClauseId[]) {
  return target === "business-day" ? "Defined term" : "Clause " + (order.indexOf(target) + 1)
}

function referenceText(target: Target, order: readonly ClauseId[]) {
  return target === "business-day" ? targets[target].title : targetLabel(target, order)
}

export function isTarget(value: unknown): value is Target {
  return typeof value === "string" && Object.hasOwn(targets, value)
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

const clauseById = new Map(clauses.map(clause => [clause.id, clause]))

export function isClauseId(value: unknown): value is ClauseId {
  return typeof value === "string" && clauseById.has(value as ClauseId)
}

function documentOrder(document: ProseMirrorNode): ClauseId[] | undefined {
  const order: ClauseId[] = []
  document.forEach(node => {
    if (node.type.name === "clause" && isClauseId(node.attrs.id)) order.push(node.attrs.id)
  })
  if (order.length === document.childCount && new Set(order).size === clauses.length && order.length === clauses.length) {
    return order
  }
}

function projectReferences(node: JSONContent, order?: readonly ClauseId[]): JSONContent {
  if (node.type === "reference" && isTarget(node.attrs?.target)) {
    const { target } = node.attrs
    return { ...node, attrs: order ? { target, label: referenceText(target, order) } : { target } }
  }
  return node.content ? { ...node, content: node.content.map(child => projectReferences(child, order)) } : node
}

const Clause = Node.create({
  name: "clause",
  content: "paragraph+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ id: { default: null }, number: { default: null } }),
  parseHTML: () => [{
    tag: "section[data-clause]",
    contentElement: ".clause-body",
    getAttrs: node => {
      const id = node.getAttribute("data-clause")
      return isClauseId(id) ? { id } : false
    },
  }],
  renderHTML: ({ node }) => {
    const clause = clauseById.get(node.attrs.id)
    return ["section", { class: "clause", "data-clause": clause?.id },
      ["h3", { contenteditable: "false" }, ["span", {}, (node.attrs.number ?? "") + "."], " " + (clause?.title ?? "")],
      ["div", { class: "clause-body" }, 0],
    ]
  },
  addProseMirrorPlugins: () => [new Plugin({
    filterTransaction: transaction => !transaction.docChanged || Boolean(documentOrder(transaction.doc)),
    appendTransaction: (transactions, _, state) => {
      if (!transactions.some(transaction => transaction.docChanged)) return
      const order = documentOrder(state.doc)
      if (!order) return
      const { tr } = state
      state.doc.descendants((node, pos, _parent, index) => {
        if (node.type.name === "clause" && node.attrs.number !== index + 1) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, number: index + 1 })
        }
        if (node.type.name === "reference" && isTarget(node.attrs.target)) {
          const label = referenceText(node.attrs.target, order)
          if (node.attrs.label !== label) tr.setNodeMarkup(pos, undefined, { ...node.attrs, label })
        }
      })
      return tr.docChanged ? tr : undefined
    },
  })],
})

export function editorDocument(draft: OrderedDraft): JSONContent {
  return { type: "doc", content: draft.order.map((id, index) => ({
    type: "clause", attrs: { id, number: index + 1 },
    content: projectReferences(draft.clauses[id], draft.order).content,
  })) }
}

export function draftFromEditor(document: ProseMirrorNode): OrderedDraft {
  const order = documentOrder(document)
  if (!order) throw Error("Invalid clause structure")
  const bodies = Object.fromEntries(order.map((id, index) => [
    id, projectReferences({ type: "doc", content: document.child(index).toJSON().content }),
  ])) as Draft
  return { order, clauses: bodies }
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
    // The clause and its opening paragraph each contribute one position.
    if (node.attrs.id === id) start = offset + 2
  })
  return start
}

export const extensions = [
  Node.create({ name: "doc", topNode: true, content: "clause+" }),
  Clause,
  StarterKit.configure({
    document: false,
    blockquote: false, bulletList: false, orderedList: false, codeBlock: false,
    heading: false, horizontalRule: false, link: false, listItem: false,
    listKeymap: false, trailingNode: false,
  }),
  Node.create({
    name: "reference",
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes: () => ({ target: { default: null }, label: { default: null } }),
    parseHTML: () => [{
      tag: "button[data-reference]",
      getAttrs: node => {
        const target = node.getAttribute("data-reference")
        return isTarget(target) ? { target } : false
      },
    }],
    renderHTML: ({ node }) => {
      const target = node.attrs.target
      if (!isTarget(target)) return ["span", {}, "Unresolved reference"]
      return ["button", {
        type: "button", "data-reference": target, class: "inline-reference",
        contenteditable: "false",
      }, node.attrs.label ?? referenceText(target, initialOrder)]
    },
  }),
]

const schema = getSchema(extensions)
export const storageKey = "crossclause:local-editor:services-agreement:v1"

export function readDraft(value: string | null): OrderedDraft {
  if (value === null) return { order: initialOrder, clauses: sample }
  const parsed = JSON.parse(value) as { version: number; clauses: Draft; order?: ClauseId[] }
  if (parsed.version !== 1 && parsed.version !== 2) throw Error("Unsupported draft format")
  for (const id of initialOrder) {
    if (parsed.clauses[id]?.type !== "doc" || !Array.isArray(parsed.clauses[id]?.content)) {
      throw Error("Invalid clause document")
    }
  }
  const order = parsed.version === 1 ? initialOrder : parsed.order
  if (!Array.isArray(order) || order.length !== clauses.length || !order.every(isClauseId) || new Set(order).size !== clauses.length) {
    throw Error("Invalid clause order")
  }
  const node = schema.nodeFromJSON(editorDocument({ order, clauses: parsed.clauses }))
  node.check()
  node.descendants(child => {
    if (child.type.name === "reference" && !isTarget(child.attrs.target)) throw Error("Invalid target")
  })
  return draftFromEditor(node)
}

export function references(content: JSONContent): Target[] {
  const values = new Set<Target>()
  function visit(node: JSONContent) {
    if (node.type === "reference" && isTarget(node.attrs?.target)) values.add(node.attrs.target)
    node.content?.forEach(visit)
  }
  visit(content)
  return [...values]
}

export function excerpt(content: JSONContent, order: readonly ClauseId[]): string {
  return (content.content ?? []).map(block => (block.content ?? []).map(node => {
    if (node.type === "reference" && isTarget(node.attrs?.target)) {
      return referenceText(node.attrs.target, order)
    }
    return node.type === "hardBreak" ? " " : node.text ?? ""
  }).join("")).join(" ")
}
