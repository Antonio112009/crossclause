// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { startTransition, useActionState, useEffect, useState } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { hitHref } from "@/components/workspace-search"
import type { OwnedSearchAccess, OwnedSearchState } from "@/lib/owned-workspace-search"
import { searchQueryLimit } from "@/lib/workspace-search"

const accessCheckMs = 5_000

export function OwnedWorkspaceSearch({ current, organisations, action, recheck }: {
  current: string
  organisations: { id: string; name: string }[]
  action: (form: FormData) => Promise<OwnedSearchState>
  recheck: (access: OwnedSearchAccess) => Promise<string[] | null>
}) {
  const t = useTranslations("workspaceSearch")
  const [validation, setValidation] = useState<{
    access: OwnedSearchAccess
    permitted?: string[] | null
    checking: boolean
  }>()
  const [state, dispatch, pending] = useActionState((_previous: OwnedSearchState, values: FormData) => action(values), {})
  const access = state.access

  useEffect(() => {
    if (!access || pending) return
    const checkedAccess = access
    let checkInProgress: { restoring: boolean; deadline: number } | null = null
    let unavailable = false

    function cancelCheck() {
      if (checkInProgress) window.clearTimeout(checkInProgress.deadline)
      checkInProgress = null
    }

    function concealResults() {
      cancelCheck()
      if (unavailable) return
      flushSync(() => setValidation(previous => ({
        access: checkedAccess,
        permitted: previous?.access === checkedAccess ? previous.permitted : undefined,
        checking: true,
      })))
    }

    function checkAccess(restoring: boolean) {
      if (unavailable || document.visibilityState !== "visible") return
      if (checkInProgress && (!restoring || checkInProgress.restoring)) return
      if (restoring) concealResults()

      const check = { restoring, deadline: window.setTimeout(() => settled(null), accessCheckMs) }
      checkInProgress = check
      function settled(permitted: string[] | null) {
        if (check !== checkInProgress) return
        cancelCheck()
        if (!permitted?.length) {
          unavailable = true
          window.clearInterval(timer)
        }
        setValidation(previous => {
          const previouslyPermitted = previous?.access === checkedAccess ? previous.permitted : undefined
          return {
            access: checkedAccess,
            permitted: permitted && previouslyPermitted !== undefined
              ? previouslyPermitted?.filter(id => permitted.includes(id)) ?? null
              : permitted,
            checking: false,
          }
        })
      }

      startTransition(async () => {
        const permitted = await recheck(checkedAccess).catch(() => null)
        settled(permitted)
      })
    }

    function recheckOnReturn() { checkAccess(true) }
    function visibility() {
      if (document.visibilityState === "visible") recheckOnReturn()
      else concealResults()
    }
    function hide(event: PageTransitionEvent) {
      if (event.persisted) concealResults()
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) recheckOnReturn()
    }

    const timer = window.setInterval(() => checkAccess(false), accessCheckMs)
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("focus", recheckOnReturn)
    window.addEventListener("pagehide", hide)
    window.addEventListener("pageshow", resume)
    return () => {
      cancelCheck()
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("focus", recheckOnReturn)
      window.removeEventListener("pagehide", hide)
      window.removeEventListener("pageshow", resume)
    }
  }, [access, pending, recheck])

  const currentValidation = validation?.access === access ? validation : undefined
  const permitted = currentValidation?.permitted
  const groups = state.groups?.filter(group => permitted === undefined || permitted?.includes(group.organisationId)) ?? []
  const issue = state.groups && !groups.length ? "unavailable" : state.issue
  const omitted = groups.length > 0 && (state.omitted || groups.length < (state.groups?.length ?? 0))

  if (organisations.length < 2) return <p className="projects-empty">{t("ownedEmpty")}</p>
  return <>
    <form className="workspace-search-form" method="post" onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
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
    {(pending || currentValidation?.checking) ? <p role="status">{t(pending ? "ownedChecking" : "ownedRechecking")}</p> : <>
      {issue && <p role="alert">{t(issue === "invalidQuery" ? "ownedQueryError"
        : issue === "invalidSelection" ? "ownedSelectionError" : "ownedUnavailable")}</p>}
      {omitted && <p role="status">{t("ownedOmitted")}</p>}
      {groups.map(group => <section key={group.organisationId} className="workspace-projects"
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
