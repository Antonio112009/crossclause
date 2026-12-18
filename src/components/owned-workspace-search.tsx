// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { startTransition, useActionState, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { hitHref } from "@/components/workspace-search"
import type { OwnedSearchState } from "@/lib/owned-workspace-search"
import { searchQueryLimit } from "@/lib/workspace-search"

export function OwnedWorkspaceSearch({ current, organisations, action }: {
  current: string
  organisations: { id: string; name: string }[]
  action: (form: FormData) => Promise<OwnedSearchState>
}) {
  const t = useTranslations("workspaceSearch")
  const [restoring, setRestoring] = useState(false)
  const [state, dispatch, pending] = useActionState(async (_previous: OwnedSearchState, values: FormData) => {
    try {
      return await action(values)
    } finally {
      setRestoring(false)
    }
  }, {})
  const lastQuery = useRef<FormData>(null)

  useEffect(() => {
    function refresh() {
      if (!lastQuery.current || pending) return
      const previous = lastQuery.current
      flushSync(() => setRestoring(true))
      startTransition(() => dispatch(previous))
    }
    function hide(event: PageTransitionEvent) {
      if (event.persisted && lastQuery.current) flushSync(() => setRestoring(true))
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) refresh()
    }
    window.addEventListener("focus", refresh)
    window.addEventListener("pagehide", hide)
    window.addEventListener("pageshow", resume)
    return () => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("pagehide", hide)
      window.removeEventListener("pageshow", resume)
    }
  }, [dispatch, pending])

  if (organisations.length < 2) return <p className="projects-empty">{t("ownedEmpty")}</p>
  return <>
    <form className="workspace-search-form" method="post" onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      lastQuery.current = values
      startTransition(() => dispatch(values))
    }}>
      <label className="identity-input">
        {t("query")}
        <input name="query" maxLength={searchQueryLimit} required />
      </label>
      <fieldset className="grid gap-2">
        <legend className="font-medium">{t("ownedSelection")}</legend>
        {organisations.map(organisation => <label key={organisation.id} className="flex items-center gap-2">
          <input type="checkbox" name="organisations" value={organisation.id} defaultChecked={organisation.id === current} />
          {organisation.name}
        </label>)}
      </fieldset>
      <Button type="submit" disabled={pending}><Search aria-hidden="true" size={16} />{t("search")}</Button>
    </form>
    {(pending || restoring) ? <p role="status">{t("ownedChecking")}</p> : <>
      {state.issue && <p role="alert">{t(state.issue === "invalidQuery" ? "ownedQueryError"
        : state.issue === "invalidSelection" ? "ownedSelectionError" : "ownedUnavailable")}</p>}
      {state.omitted && <p role="status">{t("ownedOmitted")}</p>}
      {state.groups?.map(group => <section key={group.organisationId} className="workspace-projects"
        aria-labelledby={`owned-search-${group.organisationId}`}>
        <h2 id={`owned-search-${group.organisationId}`}>{group.name}</h2>
        {group.hits.length ? <ul className="organisation-list">
          {group.hits.map(hit => {
            const href = hitHref(group.organisationId, hit, true)
            return <li key={href}>
              <Link href={href} prefetch={false} className="organisation-link workspace-search-result">
                <span className="organisation-title">
                  <strong>{hit.title}</strong>
                  <span>{t(`kinds.${hit.kind}`)}{hit.contractId && hit.revision ? " · " + t("revision", { number: hit.revision }) : ""}</span>
                  {hit.snippet && <span className="workspace-search-snippet">{hit.snippet}</span>}
                </span>
              </Link>
            </li>
          })}
        </ul> : <p className="projects-empty">{t("empty")}</p>}
      </section>)}
    </>}
  </>
}
