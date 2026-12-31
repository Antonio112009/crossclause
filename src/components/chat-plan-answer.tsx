// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, ListChecks } from "lucide-react"
import type { ReactNode } from "react"
import type { ChatMessage, ChatPassage } from "@/lib/document-conversation"
import { PlanNegotiationResult } from "./plan-negotiation"
import type { NegotiationFinding } from "@/lib/negotiation"
import { reviewPriorities } from "@/lib/chat-review-plan"
import { chargeOf, checkOf, reviewGroups } from "@/lib/review-continuation"
import { Button } from "@/components/ui/button"
import "./chat-review-plan.css"

type Entry = { message: ChatMessage; group?: ChatMessage[]; priorGoals?: string[] }

// Keep the underlying question/answer pairs intact for decisions, audit and search.
// An intervening ordinary chat turn never becomes part of a review.
export function groupPlanTurns(messages: ChatMessage[], visible: ChatMessage[], groups = reviewGroups(messages)): Entry[] {
  const hits = new Set(visible)
  const questions = new Map<ChatMessage, ChatMessage>()
  for (let i = 1; i < messages.length; i += 2) {
    if (messages[i].plan) questions.set(messages[i], messages[i - 1])
  }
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
    if (answer.plan.stepIndex === 0 && group.at(-1)?.plan?.id === answer.plan.id &&
        group.some(item => hits.has(item) || hits.has(questions.get(item)!))) {
      const priorGoals = [...new Set(group.map(item => questions.get(item)!.text))].filter(text => text !== question.text)
      entries.push({ message: question }, { message: answer, group, priorGoals })
    }
  }
  return entries
}

export function ChatPlanAnswer({ group, revision, browse, render, negotiation, dismiss, children, priorGoals }: {
  priorGoals?: string[]
  children?: ReactNode
  negotiation?: NegotiationFinding
  dismiss: () => void
  group: ChatMessage[]
  revision: number
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  render: (message: ChatMessage) => ReactNode
}) {
  const t = useTranslations("reviewPlan")
  const party = useTranslations("contractAttack")
  const format = useFormatter()
  const pounds = (value: number) => format.number(value / 100, { style: "currency", currency: "GBP" })
  const plan = group.at(-1)!.plan!
  const kind = checkOf
  const cost = chargeOf
  const settled = group.reduce((sum, message) => sum + cost(message), 0)
  const versions = new Set(group.map(item => item.plan!.id)).size
  const prior = group.filter(item => item.plan!.id !== plan.id).reduce((sum, item) => sum + cost(item), 0)
  const specialist = group.filter(item => ["research", "simulation", "memory"].includes(kind(item)))
  const flags = group.reduce((sum, message) => sum + (message.plan?.local?.attention ?? 0), 0)
  const pending = plan.steps.slice(plan.stepIndex + 1)
  const missing = pending.length
  const { count, decisions } = reviewPriorities(group)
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
    <p className="plan-info">{t("rev", { revision: plan.revision })} · {party(plan.role)} · {t("complete", { done: group.length, total: group.length + missing })}</p>
    {priorGoals?.length ? <details>
      <summary>{t("repriced", { count: versions })}</summary>
      {priorGoals.map(goal => <p key={goal} dir="auto">{t("pendingGoal", { goal })}</p>)}
    </details> : versions > 1 && <p className="plan-info">{t("repriced", { count: versions })}</p>}
    {revision !== plan.revision && <p role="status">{t("outdated")}</p>}
    {missing > 0 && <p role="status">{t("incomplete")} · {pending.map(id => t("kind." + id)).join(", ")}</p>}
    <p>{[group.some(item => item.review) && t("findings", { count }),
      group.some(item => item.plan?.local) && t("highlights", { count: flags })].filter(Boolean).join(" · ")}</p>
    {decisions.length || flags ? <h4>{t("decisions")}</h4> : !count && !missing && !specialist.length && !plan.steps.includes("negotiation") && <p>{t("quiet")}</p>}
    {decisions.slice(0, 3).map(({ finding, message, sources }) => {
      const source = finding.evidence[0]
      return <section className="plan-decision" data-severity={finding.severity} key={message.id + finding.id}>
        <small>{t(finding.severity)} · {sources.map(item => t("kind." + kind(item))).join(" + ")}</small>
        <strong>{finding.title}</strong>
        <p>{finding.risk}</p>
        {finding.question && finding.question !== finding.risk && <p>{finding.question}</p>}
        {source && <Button type="button" size="sm" variant="link" onClick={event => browse(source, event.currentTarget)}>
          {source.label}<ArrowUpRight data-icon="inline-end" />
        </Button>}
        <div className="plan-actions">
          {sources.map(item => <Button key={item.id} type="button" size="xs" variant="outline" onClick={() => reveal(item)}>
            {sources.length > 1 ? t("evidence", { name: t("kind." + kind(item)) }) : t("details")}
          </Button>)}
        </div>
      </section>
    })}
    {localIssues.map(item => <button key={item.id} type="button" className="plan-local-alert"
      onClick={() => reveal(item)}>{item.text.split("\n")[0]}</button>)}
    {!count && group.filter(item => item.review).map(item => <p key={item.id}>{item.text}</p>)}
    {specialist.filter(item => !localIssues.includes(item)).map(item =>
      <button key={item.id} className="plan-local-alert" type="button" onClick={() => reveal(item)}>
        <strong>{t("kind." + kind(item))}</strong>
        <span className="block line-clamp-3">{item.text.split("\n")[0]}</span>
      </button>)}
    {negotiation && plan.revision === revision && <section className="plan-private">
      <PlanNegotiationResult finding={negotiation} />
      <Button type="button" variant="outline" size="sm" onClick={dismiss}>{t("hideReturn")}</Button>
    </section>}
    {children}
    <h4>{t("details")}</h4>
    {group.map(item => <details data-plan-result={kind(item)} key={item.id} ref={node => {
      if (node) sections.set(item.id, node)
      else sections.delete(item.id)
    }}>
      <summary>{t("kind." + kind(item))} · {pounds(cost(item))}</summary>
      <div className="plan-result-body">{render(item)}</div>
    </details>)}
    {missing > 0 && <p className="plan-info">{t("partialCost")}</p>}
    <p className="plan-info">{t("savedCost")} · {pounds(settled)} / {t("est", { cost: pounds(prior + plan.maxPence) })}</p>
    <p className="plan-info">{t("notVerdict")}</p>
  </article>
}
