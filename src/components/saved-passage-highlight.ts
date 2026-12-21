// SPDX-License-Identifier: AGPL-3.0-only
import { Extension, type Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { ClauseNoteRange } from "@/lib/clause-notes"

type HighlightRange = ClauseNoteRange & { descriptionId: string; kind: "note" | "marker" | "reference" }
const key = new PluginKey<DecorationSet>("savedPassageHighlight")

export const SavedPassageHighlight = Extension.create({
  name: "savedPassageHighlight",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const selection: HighlightRange | undefined = transaction.getMeta(key)
          if (!selection) return transaction.docChanged ? DecorationSet.empty : previous
          const { from, to, descriptionId, kind } = selection
          if (from < 1 || from >= to || to >= transaction.doc.content.size) return DecorationSet.empty
          const attrs = { class: `saved-${kind}-highlight`, "aria-describedby": descriptionId }
          const highlight = kind === "reference"
            ? Decoration.node(from, to, attrs)
            : Decoration.inline(from, to, { ...attrs, nodeName: "mark" })
          return DecorationSet.create(transaction.doc, [highlight])
        },
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})

export function showSavedPassageHighlight(editor: Editor, range: HighlightRange) {
  editor.view.dispatch(editor.state.tr.setMeta(key, range).setMeta("addToHistory", false))
}
