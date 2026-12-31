// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { createTranslator, useFormatter, useLocale, useTranslations } from "next-intl"
import { useEffect, useEffectEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import type { MemoryFact, RunContractTest, TestRef } from "@/lib/contract-tests"
import { planFactLimit, planMemoryMessages } from "@/lib/plan-memory"

type Props = {
  manage: RunContractTest
  value: TestRef[]
  onChange: (refs: TestRef[]) => void
  disabled?: boolean
}

export function PlanMemory({ manage, value, onChange, disabled }: Props) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const t = createTranslator({ locale, messages: planMemoryMessages[locale] })
  const ct = useTranslations("contractTests")
  const format = useFormatter()
  const [facts, setFacts] = useState<MemoryFact[]>()
  const [problem, setProblem] = useState<"stale" | "unavailable">()
  const [search, setSearch] = useState("")
  const [attempt, setAttempt] = useState(0)
  const update = useEffectEvent((entries?: MemoryFact[]) => {
    const stale = value.some(pin => !entries?.some(entry => entry.id === pin.id && entry.version === pin.version))
    if (stale) onChange([])
    setProblem(!entries ? "unavailable" : stale ? "stale" : undefined)
    setFacts(entries)
  })

  useEffect(() => {
    let active = true
    void manage({ action: "memory" }).then(response => {
      if (active) update(response.status === "memory" ? response.facts.filter(fact => fact.clientId === null) : undefined)
    }).catch(() => { if (active) update() })
    function refresh() { setAttempt(n => n + 1) }
    window.addEventListener("focus", refresh)
    return () => {
      active = false
      window.removeEventListener("focus", refresh)
    }
  }, [attempt, manage])

  const query = search.trim().toLowerCase()
  const shown = facts?.filter(fact => fact.text.toLowerCase().includes(query))
  return <fieldset disabled={disabled} className="grid min-w-0 gap-2" data-plan-memory="">
    <legend>{ct("memory.choose")} · {ct("company")}</legend>
    <p className="plan-info">{t("select", { limit: planFactLimit })}</p>
    {problem && <p role="alert">{ct("memory." + problem)}</p>}
    {!facts && !problem && <p role="status">{ct("memory.loading")}</p>}
    {facts?.length === 0 && <p>{ct("memory.empty")}</p>}
    {!!facts?.length && <>
      {facts.length > 6 && <input type="search" className="w-full rounded-md border px-2 py-1"
        placeholder={ct("memory.search")} aria-label={ct("memory.search")} value={search}
        onChange={event => setSearch(event.target.value)} />}
      <div className="grid max-h-56 gap-1 overflow-y-auto">
        {!shown?.length && <p>{ct("memory.noMatches")}</p>}
        {shown?.map(({ id, version, kind, text, updated }) => {
          const index = value.findIndex(pin => pin.id === id && pin.version === version)
          const selected = index >= 0
          return <label key={id} className="flex items-start gap-2 rounded-md p-2 has-checked:bg-muted">
            <input type="checkbox" className="mt-1 shrink-0 accent-primary" data-plan-fact="" checked={selected}
              disabled={!selected && value.length >= planFactLimit}
              onChange={() => {
                setProblem(undefined)
                onChange(selected ? value.filter(pin => pin.id !== id) : [...value, { id, version }])
              }} />
            <span className="min-w-0">
              <small className="block">{selected && (index + 1) + ". "}{ct(kind)} · {ct("memory.revision", {
                version, date: format.dateTime(new Date(updated), { timeZone: "UTC", dateStyle: "medium" }),
              })}</small>
              {text}
            </span>
          </label>
        })}
      </div>
    </>}
    <div className="plan-actions">
      <small role="status">{t("count", { selected: value.length, limit: planFactLimit })}</small>
      <Button type="button" variant="ghost" size="sm" onClick={() => setAttempt(n => n + 1)}>
        {ct("memory.reload")}
      </Button>
    </div>
  </fieldset>
}
