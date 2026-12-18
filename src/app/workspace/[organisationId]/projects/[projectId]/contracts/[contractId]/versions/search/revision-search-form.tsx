// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { searchQueryLimit, searchResultLimit, type RevisionSearchState } from "@/lib/workspace-search"

export function RevisionSearchForm({ contract, revision, action }: {
  contract: string
  revision: number
  action: (_previous: RevisionSearchState, form: FormData) => Promise<RevisionSearchState>
}) {
  const t = useTranslations("revisionSearch")
  const [query, setQuery] = useState("")
  const [{ hits, error }, submit, pending] = useActionState(action, { hits: null })
  return <>
    <form className="identity-form workspace-search-form" action={submit} role="search" aria-label={t("landmark")}>
      <div className="identity-input">
        <label htmlFor="revision-words">{t("query")}</label>
        <input id="revision-words" type="search" name="query" value={query} onChange={event => setQuery(event.target.value)}
          maxLength={searchQueryLimit} autoComplete="off" required />
      </div>
      <Button type="submit" disabled={pending}><Search aria-hidden="true" />{pending ? t("searching") : t("search")}</Button>
    </form>
    <div role="status" className="workspace-search-status">
      {pending ? t("searching") : hits && (hits.length ? t(hits.length === searchResultLimit ? "limited" : "count", { count: hits.length }) : t("empty"))}
    </div>
    {error && <p role="alert" className="identity-error">{t(`errors.${error}`)}</p>}
    {!!hits?.length && <section className="workspace-projects" aria-labelledby="revision-matches">
      <h2 id="revision-matches">{t("matches")}</h2>
      <ul className="organisation-list">
        {hits.map(hit => <li key={hit.clause}>
          <Link href={contractLink(contract, { revision, clause: hit.clause })} className="organisation-link workspace-search-result">
            <span className="organisation-title">
              <strong>{hit.title}</strong>
              {hit.snippet && <span className="workspace-search-snippet">{hit.snippet}</span>}
            </span>
          </Link>
        </li>)}
      </ul>
    </section>}
  </>
}
