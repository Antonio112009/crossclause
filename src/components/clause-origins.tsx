// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { clauseOriginKey, readClauseOrigins, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ClauseOrigins({ clause, draft, inspect }: {
  clause: ClauseId
  draft: OrderedDraft
  inspect: (id: ClauseId, origin: HTMLElement) => void
}) {
  const t = useTranslations("editorInspector.origins")
  const origins = readClauseOrigins(draft.clauses[clause]?.attrs?.origins)
  if (!origins.length) return null

  return <section className="linked" aria-label={t("title")}>
    <h4>{t("title")}</h4>
    <ul className="space-y-3 text-sm">
      {origins.reverse().map(origin => {
        const sourcePresent = draft.order.includes(origin.source)
        return <li key={clauseOriginKey(origin)}>
          <p>{t(origin.operation, { heading: origin.heading, source: origin.sourceHeading })}</p>
          {!sourcePresent && <p className="text-xs text-muted-foreground">{t("removed")}</p>}
          {sourcePresent && origin.source !== clause && <button type="button" className="rounded-sm text-primary underline underline-offset-2"
            onClick={event => inspect(origin.source, event.currentTarget)}>{t("inspect", { title: targetTitle(origin.source, draft.clauses) })}</button>}
        </li>
      })}
    </ul>
  </section>
}
