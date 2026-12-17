// SPDX-License-Identifier: AGPL-3.0-only
import { Node } from "@tiptap/core"
import { noteText } from "./clause-notes.ts"
import type { OrderedDraft } from "./contract.ts"

export const Footnote = Node.create({
  name: "footnote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ text: { default: null }, number: { default: null } }),
  parseHTML: () => [{
    tag: "sup[data-footnote]",
    getAttrs: node => {
      const text = noteText(node.getAttribute("data-footnote-text"))
      return text ? { text } : false
    },
  }],
  renderHTML: ({ node }) => {
    const text = noteText(node.attrs.text)
    const number = node.attrs.number ?? "?"
    return ["sup", { "data-footnote": number, "data-footnote-text": text, class: "document-footnote", contenteditable: "false" },
      ["button", { type: "button", "aria-label": `Footnote ${number}`, title: text }, String(number)]]
  },
})

export function documentFootnotes(draft: OrderedDraft) {
  const notes: string[] = []
  for (const id of draft.order) {
    for (const paragraph of draft.clauses[id].content ?? []) {
      for (const child of paragraph.content ?? []) {
        if (child.type !== "footnote") continue
        const text = noteText(child.attrs?.text)
        if (text) notes.push(text)
      }
    }
  }
  return notes
}
