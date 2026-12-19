// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseNumber } from "@/lib/clause-hierarchy"
import { Extension, type Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { DraftCursor, DraftParticipant } from "@/lib/draft-save"

export type VisibleCursor = { participant: DraftParticipant; cursor: DraftCursor; clause: ClauseNumber }
const key = new PluginKey<DecorationSet>("draftCursors")

function caret(name: string) {
  const marker = document.createElement("span")
  marker.className = "draft-caret"
  marker.setAttribute("aria-hidden", "true")
  const label = document.createElement("span")
  label.textContent = name
  marker.append(label)
  return marker
}

export const DraftCursorOverlays = Extension.create({
  name: "draftCursorOverlays",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const positions: VisibleCursor[] | undefined = transaction.getMeta(key)
          if (!positions) return transaction.docChanged ? DecorationSet.empty : previous
          const marks: Decoration[] = []
          for (const { participant, cursor } of positions) {
            const from = Math.min(cursor.anchor, cursor.head)
            const to = Math.max(cursor.anchor, cursor.head)
            if (from !== to) marks.push(Decoration.inline(from, to, { class: "draft-peer-selection" }))
            marks.push(Decoration.widget(cursor.head, () => caret(participant.name), {
              key: participant.id + ":" + participant.name,
              side: 1,
            }))
          }
          return DecorationSet.create(transaction.doc, marks)
        },
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})

export function showDraftCursors(editor: Editor, cursors: VisibleCursor[]) {
  editor.view.dispatch(editor.state.tr.setMeta(key, cursors).setMeta("addToHistory", false))
}
