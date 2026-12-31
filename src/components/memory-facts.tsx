// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { ArrowRight, Building2, ChevronDown, History, Network, Pencil, UsersRound } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { MemoryFact, TestOperation } from "@/lib/contract-tests"
import type { AgreementRef, ProfileFact } from "@/lib/memory-dashboard"

export type ChangeMemory = (item: AgreementRef, operation: TestOperation) => Promise<boolean>

export function FactText({ fact, current }: { fact: Pick<MemoryFact, "kind" | "text" | "source">; current?: boolean }) {
  const ct = useTranslations("contractTests")
  return <div className="md-fact-text">
    <p dir="auto">{fact.text}</p>
    <div className="md-meta">
      {!current && <span>{ct(fact.kind)}</span>}
      {fact.source && <span>{ct("sourceLabel")} · <bdi>{fact.source}</bdi></span>}
    </div>
  </div>
}

export function Version({ fact }: { fact: MemoryFact }) {
  const ct = useTranslations("contractTests")
  const format = useFormatter()
  return <time dateTime={fact.updated}>{ct("memory.revision", {
    version: fact.version, date: format.dateTime(new Date(fact.updated), { dateStyle: "medium", timeStyle: "short" }),
  })}</time>
}

export function FactCard({ fact, name, linked, openTests, change, impact }: {
  fact: ProfileFact; name: string; linked: number; openTests: () => void; change: ChangeMemory; impact: () => void
}) {
  const t = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const [editing, edit] = useState(false)
  const [forgetting, forget] = useState(false)
  const ref = { id: fact.id, version: fact.version }
  const Icon = fact.clientId ? UsersRound : Building2
  return <article data-md-fact={fact.id} className="md-entry">
    <div className="md-row md-between">
      <div className="md-row"><Icon size={16} aria-hidden="true" />
        <strong dir="auto">{name}</strong><span className="md-kind" data-kind={fact.kind}>{ct(fact.kind)}</span>
      </div>
      <Version fact={fact} />
    </div>
    {editing ? <form className="md-stack" onSubmit={async event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const updated = await change(fact, { action: "remember", ref, fact: {
        clientId: fact.clientId, kind: form.get("kind") as MemoryFact["kind"],
        text: String(form.get("statement")).trim(), source: String(form.get("source")).trim(),
      } })
      if (updated) edit(false)
    }}>
      <label>{ct("memory.statement")}<textarea data-md-text="" name="statement" required rows={2} dir="auto"
        defaultValue={fact.text} maxLength={400} /></label>
      <div className="md-row">
        <label>{ct("kind")}<select name="kind" defaultValue={fact.kind}>
          {(["confirmed", "unknown", "hypothetical"] as const).map(key => <option key={key} value={key}>{ct(key)}</option>)}
        </select></label>
        <label className="md-grow">{ct("sourceLabel")}<input data-md-source="" name="source" dir="auto"
          defaultValue={fact.source} maxLength={200} /></label>
      </div>
      <p className="md-meta">{t("preserve")}</p>
      {forgetting ? <div className="md-warning">
        <strong>{ct("memory.confirm")}</strong><p>{t("forget")}</p>
        <div className="md-row">
          <Button variant="outline" type="button" onClick={() => forget(false)}>{ct("cancel")}</Button>
          <Button type="button" onClick={() => void change(fact, { action: "forget", ref })}>{ct("memory.delete")}</Button>
        </div>
      </div> : <div className="md-row">
        <Button type="button" variant="ghost" onClick={() => forget(true)}>{ct("memory.delete")}</Button>
        <span className="md-grow" />
        <Button type="button" variant="outline" onClick={() => edit(false)}>{ct("cancel")}</Button>
        <Button data-md-save="" type="submit">{t("save")}</Button>
      </div>}
    </form> : <>
      <FactText fact={fact} current />
      <div className="md-row md-between">
        {linked ? <button type="button" className="md-link" onClick={openTests}>
          {t("linked", { count: linked })}<ArrowRight size={14} aria-hidden="true" /></button> :
          <span className="md-meta">{t("unlinked")}</span>}
        <div className="md-row">
          <Button data-mi-open="" type="button" variant="outline" size="sm" onClick={impact}>
            <Network data-icon="inline-start" aria-hidden="true" />{t("impact.title")}
          </Button>
          <Button data-md-edit="" type="button" variant="ghost" size="sm" onClick={() => edit(true)}>
            <Pencil data-icon="inline-start" aria-hidden="true" />{ct("memory.edit")}
          </Button>
        </div>
      </div>
    </>}
    {fact.version > 1 && <details>
      <summary data-md-history=""><History size={15} aria-hidden="true" />{t("history")}
        <ChevronDown size={14} aria-hidden="true" /></summary>
      <ol className="md-timeline">
        {[fact, ...fact.history].map(item => <li key={item.version} data-md-version={item.version}>
          <Version fact={item} /><FactText fact={item} />
        </li>)}
      </ol>
      {fact.version > fact.history.length + 1 && <p className="md-meta">{t("missingHistory")}</p>}
    </details>}
  </article>
}
