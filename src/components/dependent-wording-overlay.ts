// SPDX-License-Identifier: AGPL-3.0-only
import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { dependencyMark } from "@/lib/contract"

const key = new PluginKey<DecorationSet>("dependentWordingOverlay")

function decorate(doc: ProseMirrorNode) {
  const present = new Set<unknown>()
  doc.forEach(clause => { present.add(clause.attrs.id) })
  const decorations: Decoration[] = []
  doc.descendants((node, position) => {
    if (node.marks.some(mark => mark.type.name === dependencyMark && !present.has(mark.attrs.target))) {
      decorations.push(Decoration.inline(position, position + node.nodeSize, { class: "unresolved-wording" }))
    }
  })
  return DecorationSet.create(doc, decorations)
}

/** Shows dependent wording whose destination is no longer in the contract. */
export const DependentWordingOverlay = Extension.create({
  name: "dependentWordingOverlay",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => decorate(state.doc),
        apply: (transaction, previous) => transaction.docChanged ? decorate(transaction.doc) : previous,
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})
