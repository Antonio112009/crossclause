// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { ArrowRight, FileText } from "lucide-react"
import { contractLink } from "@/lib/contract-links"
import type { DocumentActivity } from "@/server/organisation-activity"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

function activityLabel(item: DocumentActivity) {
  if (item.restoredFrom !== null) return `Restored revision ${item.restoredFrom}`
  if (item.undoesRevision !== null) return `Reversed revision ${item.undoesRevision}`
  return item.revision === 1 ? "Created draft" : "Saved edits"
}

export function RecentActivity({ organisationId, activity, compact = false }: {
  organisationId: string; activity: DocumentActivity[] | null; compact?: boolean
}) {
  const titleId = `recent-activity-${organisationId}`
  return <section className={compact ? "home-document-activity" : "workspace-projects"} aria-labelledby={titleId}>
    <h2 id={titleId}>Recent document activity</h2>
    {activity === null ? <p role="status">Recent document activity is unavailable.</p> :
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
                <time dateTime={item.savedAt.toISOString()}>{utcDate.format(item.savedAt)} UTC</time>
              </span>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul> : <p className="projects-empty">No saved document activity.</p>}
  </section>
}
