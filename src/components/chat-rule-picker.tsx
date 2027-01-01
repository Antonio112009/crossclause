// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Popover } from "@base-ui/react/popover"
import { ArrowLeft, ArrowUpRight, BookOpenCheck, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { LoadRules, RuleChoice, RuleResult, RuleSummary } from "@/lib/chat-rules"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { navigatePicker } from "./chat-picker-navigation"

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
  const picker = useTranslations("documentChat.picker")
  const company = useTranslations("companyExperience")
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState("")
  const [request, setRequest] = useState<{ choice?: RuleChoice }>({})
  const [result, setResult] = useState<RuleResult | null>()

  function select(choice?: RuleChoice) {
    setResult(undefined)
    setRequest({ choice })
  }
  useLayoutEffect(() => {
    (search.current ?? previous.current)?.focus()
    if (results.current) results.current.scrollTop = 0
  }, [request])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const anchor = { conversation, revision }
    load(request.choice ? { ...anchor, ...request.choice } : anchor, signal).then(response => {
      if (!signal.aborted) setResult(response)
    }).catch(() => {
      if (!signal.aborted) setResult(null)
    })
    return () => controller.abort()
  }, [conversation, revision, load, request])

  const title = (rule: RuleSummary) => rule.title ?? company(`topics.${rule.topic}`)
  const meta = (rule: RuleSummary) => company("version", { version: rule.version }) + " · " + company(`scopes.${rule.scope}`)
  const rules = result && "rules" in result ? result.rules : []
  const matches = rules.filter(rule => title(rule).toLowerCase().includes(query.trim().toLowerCase()))
  const detail = result && "rule" in result ? result : undefined

  return <div className="chat-picker-body" onKeyDown={event => navigatePicker(event, search, results, close)}>
    <div>
      <div className="chat-tool-search">
        <Button type="button" ref={previous} size="sm" variant="ghost" className="justify-self-start"
          onClick={() => request.choice ? select() : back()}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t(request.choice ? "list" : "back")}
        </Button>
        <Popover.Close ref={close} aria-label={picker("close")} render={<Button type="button" size="icon-sm" variant="ghost" />}>
          <X aria-hidden="true" />
        </Popover.Close>
      </div>
      {!request.choice && <div className="chat-tool-search">
        <Search aria-hidden="true" size={16} />
        <input type="search" ref={search} aria-label={t("find")} placeholder={t("find")} value={query}
          autoComplete="off" spellCheck={false} onChange={event => {
            setQuery(event.currentTarget.value)
            if (results.current) results.current.scrollTop = 0
          }} />
      </div>}
    </div>
    {result === undefined ? <p role="status" className="p-3">{t("loading")}</p> :
      result === null ? <div className="chat-picker-preview">
        <p role="alert">{t("error")}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => select()}>{company("refresh")}</Button>
      </div> : detail ? <div className="chat-picker-preview">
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
      </div>}
  </div>
}
