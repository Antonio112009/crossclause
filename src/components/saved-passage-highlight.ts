// SPDX-License-Identifier: AGPL-3.0-only
import { Extension, type Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { ClauseNoteRange } from "@/lib/clause-notes"

type HighlightRange = ClauseNoteRange & { descriptionId: string } & (
  { kind: "note" | "marker" | "reference" } |
  { kind: "proposal"; number: number; replacement: string; proposedLabel: string }
)
const key = new PluginKey<DecorationSet>("savedPassageHighlight")

export const SavedPassageHighlight = Extension.create({
  name: "savedPassageHighlight",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const selection: HighlightRange | null | undefined = transaction.getMeta(key)
          if (selection === undefined) return transaction.docChanged ? DecorationSet.empty : previous
          if (!selection) return DecorationSet.empty
          const { from, to, descriptionId, kind } = selection
          if (from < 1 || from >= to || to >= transaction.doc.content.size) return DecorationSet.empty
          if (kind === "reference") return DecorationSet.create(transaction.doc, [
            Decoration.node(from, to, { class: "saved-reference-highlight", "aria-describedby": descriptionId }),
          ])
          const decorations = [Decoration.inline(from, to, {
            nodeName: "mark", class: `saved-${kind}-highlight`, "aria-describedby": descriptionId,
            ...(kind === "proposal" ? { "data-proposal": String(selection.number), tabindex: "-1" } : {}),
          })]
          if (kind === "proposal") decorations.push(Decoration.widget(to, view => {
            const insertion = view.dom.ownerDocument.createElement("ins")
            insertion.className = "saved-proposal-insertion"
            insertion.contentEditable = "false"
            insertion.title = selection.proposedLabel
            const label = insertion.ownerDocument.createElement("span")
            label.className = "sr-only"
            label.textContent = selection.proposedLabel + " "
            insertion.append(label, selection.replacement)
            return insertion
          }, { side: 1, ignoreSelection: true }))
          return DecorationSet.create(transaction.doc, decorations)
        },
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})

export function showSavedPassageHighlight(editor: Editor, range: HighlightRange | null) {
  editor.view.dispatch(editor.state.tr.setMeta(key, range).setMeta("addToHistory", false))
}
