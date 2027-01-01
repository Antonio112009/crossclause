// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState } from "react"
import { History } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { OrderedDraft } from "@/lib/contract"
import type { LoadScenarioBasis, ScenarioBasis } from "@/lib/scenarios"

const recent = 10

// The parent remounts on a new head, conversation or model. Keep historical
// wording in the open picker only. A late response cannot switch the source.
export function useChatRevision(latest: OrderedDraft, head: number, locked?: number, load?: LoadScenarioBasis) {
  const [requested, setRequested] = useState(head)
  const revision = locked ?? requested
  const [response, setResponse] = useState<{ revision: number; attempt: number; result: ScenarioBasis }>()
  const [attempt, setAttempt] = useState(0)
  const result = response?.revision === revision && response.attempt === attempt ? response.result : undefined
  useEffect(() => {
    if (!load || revision === head || !revision) return
    let current = true
    load(revision, head).then(result => {
      if (current) setResponse({ revision, attempt, result })
    }).catch(() => {
      if (current) setResponse({ revision, attempt, result: { status: "unavailable" } })
    })
    return () => { current = false }
  }, [head, revision, load, attempt])

  function choose(number: number) {
    setResponse(undefined)
    setRequested(number)
    setAttempt(value => value + 1)
  }
  const draft = revision === head ? latest : result?.status === "ready" ? result.draft : undefined
  const failed = !draft && (!load || !!result)
  return { revision, draft, failed, choose }
}

export function ChatRevisionChoice({ head, revision, choose }: {
  head: number
  revision: number
  choose: (number: number) => void
}) {
  const t = useTranslations("documentChat.picker")
  const chat = useTranslations("documentChat")
  const [number, setNumber] = useState("")
  const [previous, setPrevious] = useState(head)
  const valid = /^\d+$/.test(number) && Number(number) > 0 && Number(number) <= head
  if (!revision) return <div className="flex min-w-0 items-center gap-1 p-2">
    <input autoFocus type="number" inputMode="numeric" min={1} max={head} value={number}
      aria-label={t("number")} placeholder={t("number")} onChange={event => setNumber(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return
        event.preventDefault()
        if (valid) choose(Number(number))
      }} />
    <Button type="button" size="sm" disabled={!valid} onClick={() => choose(Number(number))}>{t("load")}</Button>
    <Button type="button" size="sm" variant="ghost" onClick={() => choose(previous)}>{t("back")}</Button>
  </div>

  // Bound the menu independently of how many autosaves the agreement has.
  const numbers = Array.from({ length: Math.min(head, recent) }, (_, i) => head - i)
  if (!numbers.includes(revision)) numbers.push(revision)
  return <label className="flex min-w-0 items-center gap-2 p-2">
    <History className="size-4 shrink-0" aria-hidden="true" />
    <select aria-label={t("revision")} value={revision} onChange={event => {
      setPrevious(revision)
      choose(event.target.value === "other" ? 0 : Number(event.target.value))
    }}>
      {numbers.map(number => <option key={number} value={number}>
        {number === head ? t("latest", { revision: head }) : chat("revision", { revision: number })}
      </option>)}
      {head > recent && <option value="other">{t("other")}</option>}
    </select>
  </label>
}
