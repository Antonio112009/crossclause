// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Building2, UserRound } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import type { ChatFact, LoadFacts } from "@/lib/chat-facts"
import { ChatRecordPicker } from "./chat-record-picker"

export function ChatFactPicker({ conversation, revision, load, back }: {
  conversation: string
  revision: number
  load: LoadFacts
  back: () => void
}) {
  const t = useTranslations("documentChat.facts")
  const memory = useTranslations("contractTests")
  const format = useFormatter()
  const profile = (fact: ChatFact) => fact.client ?? memory("company")
  const meta = (fact: ChatFact) => memory(fact.kind) + " · " + memory("memory.revision", {
    version: fact.version, date: format.dateTime(new Date(fact.updated), { dateStyle: "medium", timeZone: "UTC" }),
  })
  return <ChatRecordPicker conversation={conversation} revision={revision} load={load} section="facts" back={back} reload={t("reload")}>
    {(result, query, select, results) => {
      if ("fact" in result) return <div className="chat-picker-preview">
        <div className="chat-picker-meta"><bdi>{result.organisation}</bdi></div>
        <strong><bdi>{profile(result.fact)}</bdi></strong>
        <p>{meta(result.fact)}</p>
        <blockquote>{result.fact.text}</blockquote>
        <p>{t("private")}</p>
      </div>
      const term = query.trim().toLowerCase()
      const matches = result.facts.filter(fact =>
        [profile(fact), memory(fact.kind), fact.text].some(value => value.toLowerCase().includes(term)))
      return <div ref={results} className="chat-picker-list">
        <p className="chat-tool-heading wrap-anywhere"><bdi>{result.organisation}</bdi> · {t("current")}</p>
        {matches.map(fact => {
          const Icon = fact.client ? UserRound : Building2
          return <button type="button" key={fact.id} onClick={() => select({ id: fact.id, version: fact.version })}>
            <Icon aria-hidden="true" size={16} />
            <span className="min-w-0 wrap-anywhere">
              <bdi>{profile(fact)}</bdi>
              <small>{meta(fact)}</small>
              <small>{fact.text}</small>
            </span>
          </button>
        })}
        {!matches.length && <p role="status" className="p-2">{t(result.facts.length ? "none" : "empty")}</p>}
      </div>
    }}
  </ChatRecordPicker>
}
