// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useState } from "react"
import { useTranslations } from "next-intl"
import type { Editor } from "@tiptap/react"
import { adjustedRange } from "@/lib/agent-edits"
import type { ChatMessage } from "@/lib/document-conversation"
import { locateProposal } from "@/components/open-clause-proposals"
import { showSavedPassageHighlight } from "@/components/saved-passage-highlight"

export function useAgentPreview(editor: Editor | null, message: ChatMessage | undefined, selected: string | undefined,
  reveal: (id: string) => void, revision: number) {
  const t = useTranslations("modelChat")
  const proposed = useTranslations("clauseProposal")("proposed")
  const [moved, setMoved] = useState<string>()
  const open = useEffectEvent(reveal)
  const edits = message?.edits
  useEffect(() => {
    if (!editor || editor.isDestroyed || !selected || !edits) return
    const current = edits.find(edit => edit.id === selected && edit.status === "pending")
    if (!current) return
    const positions = edits.flatMap((edit, index) => {
      if (edit.status !== "pending") return []
      const range = locateProposal(editor, edit.clause, { range: adjustedRange(edit, edits), original: edit.original })
      return range ? [{ ...range, id: edit.id, label: t("mark", { number: index + 1, quote: edit.original }) }] : []
    })
    if (!positions.some(item => item.id === selected)) {
      setMoved(selected)
      return
    }
    setMoved(undefined)
    showSavedPassageHighlight(editor, {
      kind: "agent", selected, edits: positions, replacement: current.replacement, proposedLabel: proposed,
    })
    const root = editor.view.dom
    function activate(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && (event.key !== "Enter" && event.key !== " " || event.isComposing)) return
      const mark = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-agent-mark]") : null
      if (!mark?.dataset.agentMark) return
      event.preventDefault()
      event.stopPropagation()
      open(mark.dataset.agentMark)
    }
    root.addEventListener("click", activate, true)
    root.addEventListener("keydown", activate, true)
    const frame = requestAnimationFrame(() => {
      root.querySelector<HTMLElement>(".saved-proposal-highlight[data-agent-mark]")?.scrollIntoView({ block: "nearest" })
    })
    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener("click", activate, true)
      root.removeEventListener("keydown", activate, true)
      if (!editor.isDestroyed) showSavedPassageHighlight(editor, null)
    }
  }, [editor, edits, selected, proposed, t, revision])
  return selected && moved === selected ? { id: selected, status: "moved" as const } : undefined
}
