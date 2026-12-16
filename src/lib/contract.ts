// SPDX-License-Identifier: AGPL-3.0-only
import { getSchema, Node, type JSONContent } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"

export const clauses = [
  { id: "definitions", title: "Definitions", number: 1 },
  { id: "services", title: "Scope of services", number: 2 },
  { id: "acceptance", title: "Delivery and acceptance", number: 3 },
  { id: "payment", title: "Fees and payment", number: 4 },
  { id: "confidentiality", title: "Confidentiality", number: 5 },
  { id: "termination", title: "Term and termination", number: 6 },
] as const

export type ClauseId = typeof clauses[number]["id"]
export type Target = ClauseId | "business-day"
export type Draft = Record<ClauseId, JSONContent>

export const targets = {
  ...Object.fromEntries(clauses.map(({ id, title, number }) => [id, {
    title, label: "Clause " + number, clause: id,
  }])),
  "business-day": { title: "Business Day", label: "Defined term", clause: "definitions" },
} as Record<Target, { title: string; label: string; clause: ClauseId }>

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

export const extensions = [
  StarterKit.configure({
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
    addAttributes: () => ({ target: { default: null } }),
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
      }, target === "business-day" ? targets[target].title : targets[target].label]
    },
  }),
]

const schema = getSchema(extensions)
export const storageKey = "crossclause:local-editor:services-agreement:v1"

export function readDraft(value: string | null): Draft {
  if (value === null) return sample
  const parsed = JSON.parse(value) as { version: number; clauses: Draft }
  if (parsed.version !== 1) throw Error("Unsupported draft format")
  return Object.fromEntries(clauses.map(({ id }) => {
    const node = schema.nodeFromJSON(parsed.clauses[id])
    node.check()
    if (node.type !== schema.topNodeType) throw Error("Invalid clause document")
    node.descendants(child => {
      if (child.type.name === "reference" && !isTarget(child.attrs.target)) throw Error("Invalid target")
    })
    return [id, node.toJSON()]
  })) as Draft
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

export function excerpt(content: JSONContent): string {
  return (content.content ?? []).map(block => (block.content ?? []).map(node => {
    if (node.type === "reference" && isTarget(node.attrs?.target)) {
      return node.attrs.target === "business-day" ? "Business Day" : targets[node.attrs.target].label
    }
    return node.type === "hardBreak" ? " " : node.text ?? ""
  }).join("")).join(" ")
}
