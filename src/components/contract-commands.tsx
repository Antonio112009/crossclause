// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "@/lib/clause-hierarchy"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Command, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { adjacentClauses, clauseSplitPoint, selectionForNote, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { clauseCodes, matchesClauseCode } from "@/lib/clause-code"
import type { ContractTab } from "@/lib/contract-tabs"

export function ContractCommands({ draft, editor, editable, selectClause, versionsHref, notesHref, proposalsHref, noteRevision, openPreview,
  searchHref, openSplit, openMerge, openMap, tabs, openTab }: {
  draft: OrderedDraft
  editor: Editor | null
  editable: boolean
  selectClause: (id: ClauseId) => void
  versionsHref?: string
  notesHref?: string
  proposalsHref?: string
  noteRevision?: number
  openPreview?: () => void
  searchHref?: string
  openSplit: () => void
  openMerge: () => void
  openMap?: () => void
  tabs: readonly ContractTab[]
  openTab: (href: string) => void
}) {
  const t = useTranslations("palette")
  const proposalText = useTranslations("clauseProposal")
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const editing = useEditorState({ editor, selector: ({ editor }) => ({
    undo: editor?.can().undo() ?? false, redo: editor?.can().redo() ?? false,
    split: editor ? Boolean(clauseSplitPoint(editor)) : false, merge: editor ? Boolean(adjacentClauses(editor)) : false,
  }) })

  const noteSelection = useEditorState({ editor, selector: ({ editor }) => editor && selectionForNote(editor.state.selection) })

  function show() {
    setQuery("")
    dialog.current?.showModal()
    search.current?.focus()
  }

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      const key = event.key.toLowerCase()
      const matchesShortcut = key === "k" || key === "л" || event.code === "KeyK"
      if (event.defaultPrevented || event.isComposing || event.repeat || event.shiftKey || event.altKey ||
        (!event.metaKey && !event.ctrlKey) || !matchesShortcut || document.querySelector("dialog:modal")) return
      event.preventDefault()
      show()
    }

    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [])

  const actions: { id: string; label: string; run: () => void }[] = []
  if (editor && editable) {
    if (editing?.undo) actions.push({ id: "undo", label: t("undo"), run: () => editor.chain().focus().undo().run() })
    if (editing?.redo) actions.push({ id: "redo", label: t("redo"), run: () => editor.chain().focus().redo().run() })
    if (editing?.split) actions.push({ id: "split-clause", label: t("split"), run: openSplit })
    if (editing?.merge) actions.push({ id: "merge-clause", label: t("merge"), run: openMerge })
  }
  if (openMap) actions.push({ id: "link-map", label: t("linkMap"), run: openMap })
  if (versionsHref) actions.push({ id: "versions", label: t("versions"), run: () => window.location.assign(versionsHref) })
  if (notesHref) actions.push({ id: "notes", label: t("notes"), run: () => window.location.assign(notesHref) })
  if (noteRevision && noteSelection) {
    const selectionLink = (href: string) => {
      const url = new URL(href, window.location.origin)
      url.search = new URLSearchParams({
        clause: noteSelection.clause, revision: String(noteRevision),
        from: String(noteSelection.from), to: String(noteSelection.to),
      }).toString()
      window.location.assign(url)
    }
    if (notesHref) actions.push({ id: "flag-selection", label: t("flagSelection"), run: () => selectionLink(notesHref) })
    if (proposalsHref && editable) actions.push({
      id: "propose-wording", label: proposalText("command"), run: () => selectionLink(proposalsHref),
    })
  }
  if (searchHref) actions.push({ id: "search", label: t("searchProject"), run: () => window.location.assign(searchHref) })
  if (versionsHref && editable) actions.push({
    id: "snapshot", label: t("snapshot"), run: () => window.location.assign(versionsHref + "#item-name"),
  })
  if (openPreview && editor) actions.push({ id: "print", label: t("print"), run: openPreview })

  const terms = query.toLowerCase().trim().split(/\s+/)
  const matches = (label: string) => terms.every(term => label.toLowerCase().includes(term))
  const matchingActions = actions.filter(action => matches(action.label))
  const matchingTabs = tabs.map(tab => ({ href: tab.href,
    label: tab.revision ? t("tabRevision", { title: tab.title, revision: tab.revision }) : tab.title,
  })).filter(tab => matches(`${t("tabs")} ${t("tabKeyword")} ${tab.label}`))
  const codes = clauseCodes(draft.order)
  const matchingClauses = [...clauseOutline(draft).values()].map(({ id, number }) => ({
    id, number, title: targetTitle(id, draft.clauses),
    code: matchesClauseCode(codes.get(id)!, query) ? codes.get(id) : undefined,
  })).filter(clause => clause.code || matches(`Clause Пункт ${clause.number} ${clause.title}`))

  function run(action: () => void) {
    dialog.current?.close()
    action()
  }

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.stopPropagation()
      if (!event.nativeEvent.isComposing) {
        event.preventDefault()
        dialog.current?.close()
      }
      return
    }
    if (event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-command-result]:enabled"))
    const focused = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.target === search.current && event.key === "Enter" && buttons[0]) {
      event.preventDefault()
      buttons[0].click()
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (event.target !== search.current && focused < 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      const next = focused === -1 && step === -1 ? buttons.at(-1) : buttons[focused + step]
      if (!next && focused === -1) return
      event.preventDefault()
      const destination = next ?? search.current
      destination?.focus()
    }
  }

  return <>
    <Button size="sm" variant="outline" className="contract-commands-trigger" aria-label={t("open")}
      aria-keyshortcuts="Meta+K Control+K" aria-haspopup="dialog" title={t("shortcut")} onClick={show}>
      <Command /><span>{t("title")}</span>
    </Button>
    <dialog aria-labelledby="contract-commands-title" className="snapshot-dialog contract-commands" ref={dialog} onKeyDown={navigate}>
      <header className="snapshot-header">
        <h2 id="contract-commands-title">{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <label className="contract-command-search">
        <Search size={16} aria-hidden="true" />
        <input ref={search} type="search" aria-label={t("searchInput")} placeholder={t("searchInput")}
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="contract-command-results">
        {matchingActions.length > 0 && <section aria-labelledby="contract-command-actions">
          <h3 id="contract-command-actions">{t("actions")}</h3>
          {matchingActions.map(action => <button key={action.id} type="button" data-command-result onClick={() => run(action.run)}>
            {action.label}
          </button>)}
        </section>}
        {matchingClauses.length > 0 && <section aria-labelledby="contract-command-clauses">
          <h3 id="contract-command-clauses">{t("clauses")}</h3>
          {matchingClauses.map(clause => <button key={clause.id} type="button" data-command-result
            disabled={!editor} onClick={() => run(() => selectClause(clause.id))}>
            <span>{t("clause", { number: clause.number })}</span>{clause.title}
            {clause.code && <span className="clause-code"> {clause.code}</span>}
          </button>)}
        </section>}
        {matchingTabs.length > 0 && <section aria-labelledby="contract-command-tabs">
          <h3 id="contract-command-tabs">{t("tabs")}</h3>
          {matchingTabs.map(tab => <button key={tab.href} type="button" data-command-result onClick={() => run(() => openTab(tab.href))}>
            {tab.label}
          </button>)}
        </section>}
        {!matchingActions.length && !matchingClauses.length && !matchingTabs.length && <p role="status">{t("empty")}</p>}
      </div>
    </dialog>
  </>
}
