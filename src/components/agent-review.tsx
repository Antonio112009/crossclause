// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, ChevronUp, ListChecks, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import type { Editor } from "@tiptap/react"
import { Button } from "@/components/ui/button"
import { AgentEditCard, type EditControls } from "@/components/agent-edit-cards"
import { useAgentPreview } from "@/components/use-agent-preview"
import type { ChatMessage } from "@/lib/document-conversation"
import type { AgentEdit } from "@/lib/agent-edits"

export function matchesEdit(edit: AgentEdit, needle: string) {
  return [edit.label, edit.original, edit.replacement, edit.reason, edit.expectedEffect].some(value =>
    value.toLocaleLowerCase().includes(needle))
}

export function ReviewLink({ edits, open, busy, trigger }: {
  edits: AgentEdit[]
  open: () => void
  busy: boolean
  trigger: (node: HTMLButtonElement | null) => void
}) {
  const t = useTranslations("agentEdits")
  const count = edits.filter(edit => edit.status === "pending").length
  return <Button ref={trigger} data-review-trigger type="button" className="h-auto min-h-9 w-full justify-start py-2 whitespace-normal"
    variant="outline" disabled={busy} onClick={open}>
    <ListChecks data-icon="inline-start" aria-hidden="true" />
    <span className="grid min-w-0 text-left">
      <span>{t(count ? "start" : "history")}</span>
      <span className="document-chat-speaker">{count ? t("remaining", { count }) : t("done")}</span>
    </span>
    <ChevronRight className="ml-auto" data-icon="inline-end" aria-hidden="true" />
  </Button>
}

type ReviewProps = Omit<EditControls, "preview" | "selected"> & {
  online: boolean
  editor: Editor | null
  message: ChatMessage
  edits: AgentEdit[]
  close: () => void
  initialSearch: string
  showReview: () => void
}

export function AgentReview({ editor, message, edits, initialSearch, showReview, close, online, ...controls }: ReviewProps) {
  const t = useTranslations("agentEdits")
  const model = useTranslations("modelChat")
  const [query, setQuery] = useState(initialSearch)
  const [finding, setFinding] = useState(Boolean(initialSearch))
  const [chosen, setChosen] = useState<string>()
  const [dismissed, setDismissed] = useState(false)
  const [notice, setNotice] = useState("")
  const heading = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const needle = query.trim().toLocaleLowerCase()
  const matches = edits.filter(edit => !needle || matchesEdit(edit, needle))
  const current = matches.find(edit => edit.id === chosen) ?? matches.find(edit => edit.status === "pending") ?? matches[0]
  const index = matches.indexOf(current)
  const count = edits.filter(edit => edit.status === "pending").length
  const selected = controls.canDecide && !dismissed && current?.status === "pending" ? current.id : undefined

  const research = Boolean(message.research)
  const focusReview = useCallback(() => {
    // A reader can already have tabbed back to the sheet by the time the
    // new card is laid out. Only redirect focus from the original control
    // or when that control disappeared during the transition.
    const origin = document.activeElement
    return requestAnimationFrame(() => {
      if (document.activeElement !== origin && document.activeElement !== document.body) return
      heading.current?.focus({ preventScroll: true })
      const transcript = heading.current?.closest("ol")
      if (heading.current && transcript) {
        const turn = heading.current.closest("li")
        const previous = turn?.previousElementSibling
        const fits = previous && heading.current.parentElement!.getBoundingClientRect().bottom -
          previous.getBoundingClientRect().top <= transcript.clientHeight - 8
        const start = (fits ? previous : turn ?? heading.current).getBoundingClientRect().top
        const headingTop = heading.current.getBoundingClientRect().top
        const location = research && headingTop - start > transcript.clientHeight / 3 ? headingTop : start
        transcript.scrollTop += location - transcript.getBoundingClientRect().top - 4
      }
    })
  }, [research])

  function jump(id: string) {
    setChosen(id)
    setDismissed(false)
    focusReview()
  }

  const moved = useAgentPreview(editor, message, selected, id => {
    if (controls.busy) return
    if (!matches.some(edit => edit.id === id)) setQuery("")
    showReview()
    jump(id)
  }, controls.revision)

  useEffect(() => {
    const frame = focusReview()
    return () => cancelAnimationFrame(frame)
  }, [focusReview])

  function filter(value: string) {
    setQuery(value)
    setDismissed(false)
    setChosen(undefined)
    setNotice("")
  }

  const decide: EditControls["decide"] = async (edit, status, reason) => {
    if (status === "accepted" && moved) return false
    if (!await controls.decide(edit, status, reason)) return false
    const at = edits.indexOf(edit)
    const next = [...edits.slice(at + 1), ...edits.slice(0, at)].find(item => item.status === "pending")
    setNotice(t("result", { number: at + 1, status: t(status) }))
    if (next && !matches.includes(next)) setQuery("")
    jump(next?.id ?? edit.id)
    return true
  }

  return <div className="agent-review grid w-full min-w-0 grid-cols-1 gap-2">
    <div className="agent-review-heading grid min-w-0 gap-1" ref={heading} tabIndex={-1}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3>{count ? t("remaining", { count }) : t("done")}</h3>
        <div className="flex gap-1">
          <Button type="button" size="icon-sm" variant="ghost" aria-label={t("find")} title={t("find")}
            aria-expanded={finding} disabled={controls.busy} onClick={() => {
              if (finding) filter("")
              else requestAnimationFrame(() => search.current?.focus())
              setFinding(!finding)
            }}>
            <Search aria-hidden="true" />
          </Button>
          {(["previous", "next"] as const).map((label, direction) => {
            const Icon = direction ? ChevronRight : ChevronLeft
            const target = matches[index + (direction ? 1 : -1)]
            return <Button key={label} type="button" size="icon" variant="outline" aria-label={t(label)}
              title={t(label)} disabled={!target || controls.busy} onClick={() => jump(target.id)}>
              <Icon aria-hidden="true" />
            </Button>
          })}
          <Button type="button" size="icon" variant="ghost" aria-label={t("back")} title={t("back")} disabled={controls.busy} onClick={close}>
            <ChevronUp aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
    <div className="agent-find relative" hidden={!finding}>
      <Search aria-hidden="true" />
      <input ref={search} type="search" placeholder={t("find")} aria-label={t("find")} value={query}
        disabled={controls.busy} onChange={event => filter(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            event.preventDefault()
            filter("")
          }
        }} />
      {query && <Button type="button" variant="ghost" size="icon-sm" aria-label={t("clear")} disabled={controls.busy}
        onClick={() => { filter(""); search.current?.focus() }}><X aria-hidden="true" /></Button>}
    </div>
    <div role="status" className="agent-review-notice">
      {notice && <p>{notice}</p>}
      {needle && <p>{current ? t("matches", { index: index + 1, total: matches.length }) : t("empty")}</p>}
    </div>
    {!controls.canDecide && current?.status === "pending" && <p className="document-chat-speaker">{model("saveFirst")}</p>}
    {current && <AgentEditCard key={current.id} {...controls} edit={current} number={edits.indexOf(current) + 1}
      research={message.research} online={online}
      total={edits.length} problem={moved ?? controls.problem} selected={selected}
      preview={edit => setDismissed(!edit)} decide={decide} />}
  </div>
}
