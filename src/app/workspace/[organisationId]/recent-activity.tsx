// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getFormatter, getLocale, getTranslations } from "next-intl/server"
import { ArrowRight, FileText } from "lucide-react"
import { contractLink } from "@/lib/contract-links"
import type { DocumentActivity } from "@/server/organisation-activity"

export async function RecentActivity({ organisationId, activity, compact = false }: {
  organisationId: string; activity: DocumentActivity[] | null; compact?: boolean
}) {
  const [t, format, locale] = await Promise.all([getTranslations("activity"), getFormatter(), getLocale()])
  const titleId = `recent-activity-${organisationId}`
  function activityLabel(item: DocumentActivity) {
    if (item.restoredFrom !== null) return t("restored", { revision: item.restoredFrom })
    if (item.undoesRevision !== null) return t("reversed", { revision: item.undoesRevision })
    return t(item.revision === 1 ? "created" : "saved")
  }
  return <section lang={locale} className={compact ? "home-document-activity" : "workspace-projects"} aria-labelledby={titleId}>
    <h2 id={titleId}>{t("heading")}</h2>
    {activity === null ? <p role="status">{t("unavailable")}</p> :
      activity.length ? <ul className="organisation-list recent-contract-activity">
        {activity.map(item => <li key={item.projectId + "/" + item.contractId}>
          <Link className="organisation-link" prefetch={false} href={contractLink(
            `/workspace/${organisationId}/projects/${item.projectId}/contracts/${item.contractId}`, { revision: item.revision },
          )}>
            <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
            <span className="organisation-title">
              <strong>{item.title}</strong>
              <span className="activity-details">
                <span>{item.author}</span>
                <span>{activityLabel(item)}</span>
                <time dateTime={item.savedAt.toISOString()}>{format.dateTime(item.savedAt, { dateStyle: "medium", timeStyle: "short" })} UTC</time>
              </span>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul> : <p className="projects-empty">{t("empty")}</p>}
  </section>
}
