// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import type { DraftingScheduleSource, InspectionScheduleSource } from "@/lib/drafting-questions"

export function DraftingScheduleSources({ sources }: { sources?: readonly InspectionScheduleSource[] }) {
  const t = useTranslations("draftingDecisions.inspectionSources")
  if (!sources?.length) return null
  return <section aria-label={t("title")}>
    <strong>{t("title")}</strong>
    {new Set(sources.map(source => source.value)).size > 1 && <p>{t("different")}</p>}
    <ul className="list-disc ps-5 wrap-anywhere">
      {sources.map(({ id, href, ...source }) => <li key={id}>
        <a className="stored-project-link" href={href} target="_blank" rel="noopener noreferrer">{t("source", source)}</a>
      </li>)}
    </ul>
  </section>
}

export function DraftingScheduleLinks({ sources }: { sources: readonly DraftingScheduleSource[] }) {
  const t = useTranslations("draftingDecisions.deepReview")
  if (!sources.length) return null
  return <section aria-label={t("sources")}>
    <strong>{t("sources")}</strong>
    <ul className="list-disc ps-5 wrap-anywhere">
      {sources.map(({ id, href, ...source }) => <li key={id}>
        <a className="stored-project-link" href={href} target="_blank" rel="noopener noreferrer">{t("source", source)}</a>
      </li>)}
    </ul>
  </section>
}
