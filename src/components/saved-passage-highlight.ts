// SPDX-License-Identifier: AGPL-3.0-only
import { Extension, type Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { ClauseNoteRange } from "@/lib/clause-notes"

type HighlightRange = ClauseNoteRange & { descriptionId: string } & (
  { kind: "note" | "marker" | "reference" | "quote" } |
  { kind: "proposal"; number: number; replacement: string; proposedLabel: string }
)
type AgentMarks = {
  kind: "agent"
  edits: (ClauseNoteRange & { id: string; label: string })[]
  selected: string
  replacement: string
  proposedLabel: string
}

function insertion(to: number, labelText: string, replacement: string) {
  return Decoration.widget(to, view => {
    const node = view.dom.ownerDocument.createElement("ins")
    node.className = "saved-proposal-insertion"
    node.contentEditable = "false"
    node.title = labelText
    const label = node.ownerDocument.createElement("span")
    label.className = "sr-only"
    label.textContent = labelText + " "
    node.append(label, replacement)
    return node
  }, { side: 1, ignoreSelection: true })
}

const key = new PluginKey<DecorationSet>("savedPassageHighlight")

export const SavedPassageHighlight = Extension.create({
  name: "savedPassageHighlight",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const selection: HighlightRange | AgentMarks | null | undefined = transaction.getMeta(key)
          if (selection === undefined) return transaction.docChanged ? DecorationSet.empty : previous
          if (!selection) return DecorationSet.empty
          if (selection.kind === "agent") {
            const marks: Decoration[] = []
            for (const { id, from, to, label } of selection.edits) {
              const chosen = id === selection.selected
              marks.push(Decoration.inline(from, to, {
                nodeName: "mark", class: chosen ? "saved-proposal-highlight" : "agent-underline",
                "data-agent-mark": id, "aria-describedby": "agent-edit-" + id,
                "aria-label": label, tabindex: "0", role: "button",
              }))
              if (chosen) marks.push(insertion(to, selection.proposedLabel, selection.replacement))
            }
            return DecorationSet.create(transaction.doc, marks)
          }
          const { from, to, descriptionId, kind } = selection
          if (from < 1 || from >= to || to >= transaction.doc.content.size) return DecorationSet.empty
          if (kind === "reference") return DecorationSet.create(transaction.doc, [
            Decoration.node(from, to, { class: "saved-reference-highlight", "aria-describedby": descriptionId }),
          ])
          const decorations = [Decoration.inline(from, to, {
            nodeName: "mark", class: `saved-${kind}-highlight`, "aria-describedby": descriptionId,
            ...(kind === "proposal" ? { "data-proposal": String(selection.number), tabindex: "-1" } : {}),
          })]
          if (kind === "proposal") decorations.push(insertion(to, selection.proposedLabel, selection.replacement))
          return DecorationSet.create(transaction.doc, decorations)
        },
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})

export function showSavedPassageHighlight(editor: Editor, range: HighlightRange | AgentMarks | null) {
  editor.view.dispatch(editor.state.tr.setMeta(key, range).setMeta("addToHistory", false))
}
