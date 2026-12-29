// SPDX-License-Identifier: AGPL-3.0-only
import { Extension, type Editor } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { ClauseId } from "@/lib/contract"

/** Links known to the reader. `current` holds the wording to show while a link needs review. */
type Links = ReadonlyMap<string, { current?: string; label?: string }>
type Marked = { clause: ClauseId } | { link: string } | null
type OverlayState = { links: Links; marked: Marked; decorations: DecorationSet }
const key = new PluginKey<OverlayState>("contractReferenceOverlay")

function decorate(doc: ProseMirrorNode, links: Links, marked: Marked) {
  if (!links.size && !marked) return DecorationSet.empty
  const decorations: Decoration[] = []
  doc.descendants((node, position) => {
    const end = position + node.nodeSize
    if (node.type.name === "clause" && marked && "clause" in marked && node.attrs.id === marked.clause) {
      decorations.push(Decoration.node(position, end, { class: "marked-passage" }))
    }
    if (node.type.name !== "textVariable") return
    const link = links.get(node.attrs.id)
    if (!link) return
    const { current, label } = link
    decorations.push(Decoration.node(position, end, {
      class: "contract-reference" + (marked && "link" in marked && marked.link === node.attrs.id ? " marked-passage" : ""),
      "data-contract-reference": node.attrs.id,
      ...(current === undefined ? {} : { "data-review": "" }),
    }))
    if (current === undefined) return
    decorations.push(Decoration.widget(end, view => {
      const review = view.dom.ownerDocument.createElement("ins")
      review.className = "contract-reference-current"
      review.contentEditable = "false"
      review.dataset.contractCurrent = node.attrs.id
      review.title = label ?? ""
      const description = review.ownerDocument.createElement("span")
      description.className = "sr-only"
      description.textContent = label + " "
      review.append(description, current)
      return review
    }, { side: -1, ignoreSelection: true, key: `${node.attrs.id}:${current}:${label}` }))
  })
  return DecorationSet.create(doc, decorations)
}

// The stored wording stays in the document until an editor confirms the change.
export const ContractReferenceOverlay = Extension.create({
  name: "contractReferenceOverlay",
  addProseMirrorPlugins() {
    return [new Plugin<OverlayState>({
      key,
      state: {
        init: () => ({ links: new Map(), marked: null, decorations: DecorationSet.empty }),
        apply(transaction, previous) {
          const update: Partial<Pick<OverlayState, "links" | "marked">> | undefined = transaction.getMeta(key)
          if (!update && !transaction.docChanged) return previous
          const { links, marked } = { ...previous, ...update }
          return { links, marked, decorations: decorate(transaction.doc, links, marked) }
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
    })]
  },
})

function update(editor: Editor, change: Partial<Pick<OverlayState, "links" | "marked">>) {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, change).setMeta("addToHistory", false))
}

export const showContractReferences = (editor: Editor, links: Links) => update(editor, { links })
export const markPassage = (editor: Editor, marked: Marked) => update(editor, { marked })
