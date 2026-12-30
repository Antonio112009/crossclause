// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useState } from "react"
import { useTranslations } from "next-intl"
import type { Editor } from "@tiptap/react"
import { TextSelection } from "@tiptap/pm/state"
import { showSavedPassageHighlight } from "@/components/saved-passage-highlight"
import { Button } from "@/components/ui/button"
import type { OpenClauseProposal, OpenClauseProposals as ProposalPage } from "@/lib/clause-proposals"
import { clauseStart, selectionForNote, type ClauseId } from "@/lib/contract"
import { proposalHistoryLink } from "@/lib/contract-links"

export function locateProposal(editor: Editor, clause: ClauseId, { range, original }: Pick<OpenClauseProposal, "range" | "original">) {
  const { doc } = editor.state
  const position = clauseStart(doc, clause)
  if (position === undefined || !range) return null
  const boundary = doc.resolve(position)
  const from = boundary.start(1) + range.from
  const to = boundary.start(1) + range.to
  if (to >= boundary.end(1)) return null
  const selection = TextSelection.between(doc.resolve(from), doc.resolve(to))
  const source = selectionForNote(selection)
  return source?.clause === clause && selection.from === from && selection.to === to &&
    doc.textBetween(from, to) === original ? { from, to } : null
}

export function OpenClauseProposals({ href, clause, revision, editor, saved, sheetVisible, reveal }: {
  href: string
  clause: ClauseId
  revision: number
  editor: Editor | null
  saved: boolean
  sheetVisible: boolean
  reveal: () => void
}) {
  const t = useTranslations("clauseProposal")
  const prefix = useId()
  const [before, setBefore] = useState<number | null>(null)
  const [page, setPage] = useState<{ cursor: number | null; result: ProposalPage | "unavailable" }>()
  const [chosen, setChosen] = useState<number>()
  const [couldNotPlace, setCouldNotPlace] = useState<number>()
  const entries = page?.cursor === before && page.result !== "unavailable" ? page.result : null
  const selected = entries?.entries.find(entry => entry.number === chosen)
  const proposedLabel = t("proposed")

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ clause, revision: String(revision) })
    if (before) query.set("before", String(before))
    void fetch(href + "/proposals/open?" + query, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw Error()
        const result: ProposalPage = await response.json()
        if (!controller.signal.aborted) setPage({ cursor: before, result })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPage({ cursor: before, result: "unavailable" })
      })
    return () => controller.abort()
  }, [href, clause, revision, before])

  useEffect(() => {
    if (!saved) setChosen(undefined)
  }, [saved])

  useEffect(() => {
    if (!selected?.range || !saved || !sheetVisible || !editor || editor.isDestroyed) return
    const { number, replacement } = selected
    const position = locateProposal(editor, clause, selected)
    if (!position) {
      setCouldNotPlace(number)
      setChosen(undefined)
      return
    }
    showSavedPassageHighlight(editor, { ...position, number, replacement, proposedLabel,
      descriptionId: prefix + "-" + number, kind: "proposal" })
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      const mark = editor.view.dom.querySelector<HTMLElement>(`[data-proposal="${number}"]`)
      if (!mark) return
      // Redrawing the passage can leave a stale browser caret that the editor would take for a later click position.
      mark.ownerDocument.getSelection()?.removeAllRanges()
      mark.focus({ preventScroll: true })
      mark.scrollIntoView({ block: "nearest", inline: "nearest" })
    })
    return () => {
      cancelAnimationFrame(frame)
      if (!editor.isDestroyed) showSavedPassageHighlight(editor, null)
    }
  }, [clause, editor, prefix, proposedLabel, saved, selected, sheetVisible])

  if (!entries || (!entries.entries.length && !before)) {
    return page?.cursor === before && page.result === "unavailable"
      ? <p className="empty-links" role="status">{t("openUnavailable")}</p> : null
  }

  return <section className="linked" aria-labelledby={prefix}>
    <h4 id={prefix}>{t("openProposals")}</h4>
    <ul className="clause-note-list">
      {entries.entries.map(entry => {
        const { number, baseRevision, status, range } = entry
        const anchored = Boolean(range) && couldNotPlace !== number
        return <li className="clause-note space-y-2" key={number}>
          <div className="clause-note-heading" id={prefix + "-" + number}>
            <strong><a className="stored-project-link" href={proposalHistoryLink(href, clause, baseRevision, number)}>
              {t("number", { number })}
            </a></strong>
            <span>{t(status === "proposed" ? "recorded" : "held")}</span>
          </div>
          {anchored ? <Button type="button" size="sm" variant={chosen === number ? "secondary" : "outline"} aria-pressed={chosen === number}
            className="h-auto min-h-7 whitespace-normal text-start"
            disabled={!editor || !saved || !sheetVisible} onClick={() => {
              if (chosen === number) setChosen(undefined)
              else {
                setChosen(number)
                reveal()
              }
            }}>
            {t("showOnSheet", { number })}
          </Button> : <p className="empty-links">{t("proposalMovedFromWording")}</p>}
        </li>
      })}
    </ul>
    {(before || entries.next) && <nav className="revision-navigation" aria-label={t("pages")}>
      {before && <Button size="sm" variant="ghost" onClick={() => { setChosen(undefined); setBefore(null) }}>{t("newest")}</Button>}
      {entries.next && <Button size="sm" variant="ghost" onClick={() => { setChosen(undefined); setBefore(entries.next) }}>{t("older")}</Button>}
    </nav>}
  </section>
}
