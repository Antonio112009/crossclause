// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import type { RecentRationale } from "@/lib/clause-rationale"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"

export function RecentClauseRationale({ href, clause, revision, saved }: {
  href: string
  clause: ClauseId
  revision: number
  saved: boolean
}) {
  const t = useTranslations("clauseRationale")
  const format = useFormatter()
  const heading = useId()
  const [recent, setRecent] = useState<RecentRationale | "unavailable">()

  useEffect(() => {
    let request: AbortController | undefined
    function load() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      void fetch(contractLink(href + "/recent", { clause, revision }), { signal: controller.signal, cache: "no-store" })
        .then(async response => {
          if (!response.ok) throw Error()
          const result: RecentRationale = await response.json()
          if (!controller.signal.aborted) setRecent(result)
        })
        .catch(() => {
          // Access may have ended, so earlier entries cannot stay on screen.
          if (!controller.signal.aborted) setRecent("unavailable")
        })
    }
    load()
    window.addEventListener("focus", load)
    return () => {
      window.removeEventListener("focus", load)
      request?.abort()
    }
  }, [href, clause, revision])

  return <section className="linked" aria-labelledby={heading}>
    <h4 id={heading}>{t("title")}</h4>
    {recent === "unavailable" ? <p className="empty-links" role="status">{t("recentUnavailable")}</p> : recent && <>
      {recent.missing && <p className="empty-links">{t("missingReasonAt", { revision: recent.missing })}</p>}
      {recent.entries.length > 0 && <ol className="clause-note-list">
        {recent.entries.map(({ id, outcome, reason, author, recordedAt, replaced }) => <li className="clause-note" key={id}>
          <div className="clause-note-heading">
            <strong>{t(`outcome.${outcome}`)}</strong>
            {replaced && <span>{t("replaced")}</span>}
          </div>
          <p className="clause-note-body line-clamp-3">{reason}</p>
          <footer><span>{author} · <time dateTime={recordedAt}>
            {format.dateTime(new Date(recordedAt), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
          </time></span></footer>
        </li>)}
      </ol>}
    </>}
    {saved && <a className="stored-project-link" href={contractLink(href, { clause, revision })}>{t("open")}</a>}
  </section>
}
