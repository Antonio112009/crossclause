// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ArrowUpRight, BookOpenCheck } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { LoadRules, RuleSummary } from "@/lib/chat-rules"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { ChatRecordPicker } from "./chat-record-picker"

type Props = {
  conversation: string
  revision: number
  href: string
  load: LoadRules
  back: () => void
  inspect?: (id: ClauseId) => void
}

export function ChatRulePicker({ conversation, revision, href, load, back, inspect }: Props) {
  const t = useTranslations("documentChat.rules")
  const company = useTranslations("companyExperience")
  const title = (rule: RuleSummary) => rule.title ?? company(`topics.${rule.topic}`)
  const meta = (rule: RuleSummary) => company("version", { version: rule.version }) + " · " + company(`scopes.${rule.scope}`)

  return <ChatRecordPicker conversation={conversation} revision={revision} load={load} section="rules" back={back} reload={company("refresh")}>
    {(result, query, select, results) => {
      const rules = "rules" in result ? result.rules : []
      const matches = rules.filter(rule => title(rule).toLowerCase().includes(query.trim().toLowerCase()))
      const detail = "rule" in result ? result : undefined
      return detail ? <div className="chat-picker-preview">
        <div className="chat-picker-meta"><bdi>{detail.organisation}</bdi><span>{company("revision", { revision })}</span></div>
        <div>
          <strong><bdi>{title(detail.rule)}</bdi></strong>
          <p>{meta(detail.rule)}</p>
        </div>
        <div className="grid gap-1 rounded-md bg-muted p-2">
          <strong aria-live="polite">{detail.outcome ? company(`statuses.${detail.outcome.status}`) : t("unchecked")}</strong>
          {detail.outcome?.status === "conflict" && <span>{company("conflictHint")}</span>}
          {!detail.rule.custom && detail.outcome?.missing.map(key => <span key={key}>{company(`questions.${key}`)}</span>)}
        </div>
        {detail.outcome?.clauses.map(({ id, label }) => <div className="chat-picker-meta" key={id}>
          {inspect && <Button type="button" size="sm" variant="outline" onClick={() => inspect(id)}>
            {t("inspect", { label })}
          </Button>}
          <a href={contractLink(href, { revision, clause: id })} target="_blank" rel="noopener noreferrer"
            aria-label={company("open", { label, revision })}>
            {company("clause", { label })}<ArrowUpRight aria-hidden="true" size={14} />
          </a>
        </div>)}
        <div className="grid gap-1">
          <p>{detail.rule.custom?.event ?? company(`events.${detail.rule.topic}`)}</p>
          <strong>{company("expected")}</strong>
          {detail.rule.safeguards.map((key, index) => {
            const missing = detail.rule.custom && detail.outcome?.missing.includes(key)
            return <div key={key} className={missing ? "rounded-md bg-muted p-2" : undefined}>
              {missing && <p>{company("missing")}</p>}
              {detail.rule.custom ? detail.rule.custom.questions[index] : company(`signals.${key}`)}
            </div>
          })}
        </div>
        <p>{company("limits")}</p>
      </div> : <div ref={results} className="chat-picker-list">
        <p className="chat-tool-heading wrap-anywhere"><bdi>{result.organisation}</bdi> · {company("revision", { revision })}</p>
        {matches.map(rule => <button type="button" key={rule.id} onClick={() => select({ id: rule.id, version: rule.version })}>
          <BookOpenCheck aria-hidden="true" size={16} />
          <span><bdi>{title(rule)}</bdi><small>{meta(rule)}</small></span>
        </button>)}
        {!matches.length && <p role="status" className="p-2">{t(rules.length ? "none" : "empty")}</p>}
      </div>
    }}
  </ChatRecordPicker>
}
