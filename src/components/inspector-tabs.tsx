// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import type { KeyboardEvent, ReactNode } from "react"
import { CircleQuestionMark, ListChecks, MessageSquare, TextQuote } from "lucide-react"
import { useTranslations } from "next-intl"

export type InspectorTab = "clause" | "questions" | "checks" | "chat"

const tabIcons = { clause: TextQuote, questions: CircleQuestionMark, checks: ListChecks, chat: MessageSquare }

export function InspectorTabs({ id, tabs, selected, select, openQuestions, scenarioNotice }: {
  id: string
  tabs: readonly InspectorTab[]
  selected: InspectorTab
  select: (tab: InspectorTab) => void
  openQuestions?: { count: number; label: string }
  scenarioNotice?: { count: number; label: string }
}) {
  const t = useTranslations("editorInspector")

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const current = tabs.indexOf(selected)
    let next = current
    switch (event.key) {
      case "ArrowLeft": next = (current - 1 + tabs.length) % tabs.length; break
      case "ArrowRight": next = (current + 1) % tabs.length; break
      case "Home": next = 0; break
      case "End": next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    select(tabs[next])
  }

  return <div className="inspector-tabs" role="tablist" aria-label={t("tabs.label")} onKeyDown={move}>
    {tabs.map(tab => {
      const counted = tab === "questions" && openQuestions?.count ? openQuestions : tab === "checks" ? scenarioNotice : undefined
      const Icon = tabIcons[tab]
      return <button key={tab} type="button" role="tab" id={`${id}-${tab}`} aria-controls={`${id}-${tab}-panel`}
        aria-selected={tab === selected} tabIndex={tab === selected ? 0 : -1}
        aria-label={counted && `${t(`tabs.${tab}`)}, ${counted.label}`} onClick={() => select(tab)}>
        <span className="inspector-tab-icon" aria-hidden="true">
          <Icon size={16} />{counted && <span className="inspector-tab-count">{counted.count}</span>}
        </span>
        {t(`tabs.${tab}`)}
      </button>
    })}
  </div>
}

export function InspectorPanel({ id, tab, labelled, hidden, children }: {
  id: string
  tab: InspectorTab
  labelled: boolean
  hidden: boolean
  children: ReactNode
}) {
  // Hidden panels stay mounted so that unfinished input survives a change of tab.
  return <div id={`${id}-${tab}-panel`} hidden={hidden}
    {...labelled && { role: "tabpanel", "aria-labelledby": `${id}-${tab}` }}>{children}</div>
}
