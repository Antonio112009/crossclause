// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, ListChecks } from "lucide-react"
import type { ReactNode } from "react"
import type { ChatMessage, ChatPassage } from "@/lib/document-conversation"
import { Button } from "@/components/ui/button"
import "./chat-review-plan.css"

type Entry = { message: ChatMessage; group?: ChatMessage[] }

// Keep the underlying question/answer pairs intact for decisions, audit and search.
// An intervening ordinary chat turn never becomes part of a review.
export function groupPlanTurns(messages: ChatMessage[], visible: ChatMessage[]): Entry[] {
  const hits = new Set(visible)
  const groups = Map.groupBy(messages.filter(message => message.plan), message => message.plan!.id)
  const entries: Entry[] = []
  for (let index = 0; index < messages.length; index += 2) {
    const question = messages[index]
    const answer = messages[index + 1]
    if (!answer?.plan) {
      if (hits.has(question)) entries.push({ message: question })
      if (hits.has(answer)) entries.push({ message: answer })
      continue
    }
    const group = groups.get(answer.plan.id)!
    if (group[0] === answer && (hits.has(question) || group.some(message => hits.has(message)))) {
      entries.push({ message: question }, { message: answer, group })
    }
  }
  return entries
}

const severity = { high: 0, medium: 1, low: 2 }

export function ChatPlanAnswer({ group, revision, browse, render }: {
  group: ChatMessage[]
  revision: number
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  render: (message: ChatMessage) => ReactNode
}) {
  const t = useTranslations("reviewPlan")
  const party = useTranslations("contractAttack")
  const format = useFormatter()
  const pounds = (value: number) => format.number(value / 100, { style: "currency", currency: "GBP" })
  const plan = group[0].plan!
  const kind = (message: ChatMessage) => plan.steps[message.plan!.stepIndex]
  const settled = group.reduce((sum, message) => sum + (message.usage?.pence ?? 0), 0)
  const flags = group.reduce((sum, message) => sum + (message.plan?.local?.attention ?? 0), 0)
  const missing = plan.steps.length - group.length
  const findings = group.flatMap(message => (message.review?.findings ?? []).map(finding => ({ finding, message })))
    .sort((a, b) => severity[a.finding.severity] - severity[b.finding.severity])
  const decisions = findings.filter(({ finding }) => !finding.edits.length || finding.edits[0].status === "pending")
  const localIssues = group.filter(message => message.plan!.local?.attention)
  const sections = new Map<string, HTMLDetailsElement>()
  function reveal(message: ChatMessage) {
    const section = sections.get(message.id)
    if (section) {
      section.open = true
      section.querySelector("summary")?.focus({ preventScroll: true })
      section.scrollIntoView({ block: "nearest" })
    }
  }
  return <article data-plan-answer="" className="plan-answer">
    <header>
      <ListChecks size={18} aria-hidden="true" />
      <h3>{t(missing ? "partial" : "answer")}</h3>
      <strong title={t("savedCost")}>{pounds(settled)}</strong>
    </header>
    <p className="plan-info">{t("rev", { revision: plan.revision })} · {party(plan.role)} · {t("complete", { done: group.length, total: plan.steps.length })}</p>
    {revision !== plan.revision && <p role="status">{t("outdated")}</p>}
    {missing > 0 && <p role="status">{t("incomplete")} · {plan.steps.slice(group.length).map(id => t("kind." + id)).join(", ")}</p>}
    <p>{[group.some(item => item.review) && t("findings", { count: findings.length }),
      group.some(item => item.plan?.local) && t("highlights", { count: flags })].filter(Boolean).join(" · ")}</p>
    {decisions.length || flags ? <h4>{t("decisions")}</h4> : !findings.length && !missing && <p>{t("quiet")}</p>}
    {decisions.slice(0, 3).map(({ finding, message }) => {
      const shared = group.find(other => other !== message && other.review?.findings.some(next =>
        next.evidence.some(item => finding.evidence.some(piece => piece.clause === item.clause))))
      const source = finding.evidence[0]
      return <section className="plan-decision" data-severity={finding.severity} key={message.id + finding.id}>
        <small>{t(finding.severity)} · {t("kind." + kind(message))}</small>
        <strong>{finding.title}</strong>
        <p>{finding.question || finding.risk}</p>
        {shared && <small>{t("combined", { name: t("kind." + kind(shared)) })}</small>}
        {source && <Button type="button" size="sm" variant="link" onClick={event => browse(source, event.currentTarget)}>
          {source.label}<ArrowUpRight data-icon="inline-end" />
        </Button>}
        <Button type="button" size="xs" variant="outline" onClick={() => reveal(message)}>{t("details")}</Button>
      </section>
    })}
    {localIssues.map(item => <button key={item.id} type="button" className="plan-local-alert"
      onClick={() => reveal(item)}>{item.text.split("\n")[0]}</button>)}
    {!findings.length && group.filter(item => item.review).map(item => <p key={item.id}>{item.text}</p>)}
    <h4>{t("details")}</h4>
    {group.map(item => <details data-plan-result={kind(item)} key={item.id} ref={node => {
      if (node) sections.set(item.id, node)
      else sections.delete(item.id)
    }}>
      <summary>{t("kind." + kind(item))} · {pounds(item.usage?.pence ?? 0)}</summary>
      <div className="plan-result-body">{render(item)}</div>
    </details>)}
    {missing > 0 && <p className="plan-info">{t("partialCost")}</p>}
    <p className="plan-info">{t("savedCost")} · {pounds(settled)} / {t("est", { cost: pounds(plan.maxPence) })}</p>
    <p className="plan-info">{t("notVerdict")}</p>
  </article>
}
