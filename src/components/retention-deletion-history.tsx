// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getFormatter, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { WorkspaceShell } from "@/app/workspace/_shell"
import type { RetentionExpiryReport } from "@/server/retention-deletion-history"

export async function RetentionDeletionHistory({ organisationId, projectId, title, back, backLabel, path, before, next, items }: {
  organisationId: string
  projectId?: string
  title: string
  back: string
  backLabel: string
  path: string
  before?: string
  next?: string | null
  items?: (RetentionExpiryReport & { id: string; title: string })[]
}) {
  const [t, format] = await Promise.all([getTranslations("deletionHistory"), getFormatter()])
  const date = (value: Date) => format.dateTime(value, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const checkedAt = Date.now()

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={back} className="workspace-back" prefetch={false}>
      <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
    </Link>
    <header className="workspace-intro">
      <h1>{title}</h1>
      <p>{t("scope")}</p>
    </header>
    <div className="workspace-projects">
      {!items ? <p role="status">{t("unavailable")}</p>
        : items.length === 0 ? <p role="status">{t("empty")}</p>
        : <ol className="organisation-list">
          {items.map(item => {
            const heading = "completed-deletion-" + item.id
            return <li key={item.id} className="version-row">
              <article aria-labelledby={heading} className="organisation-title">
                <h2 id={heading} className="[overflow-wrap:anywhere]">{item.title}</h2>
                <p>{t("request")} <code className="[overflow-wrap:anywhere]">{item.requestId}</code></p>
                <p>{t("deleted")} <time dateTime={item.completedAt.toISOString()}>{date(item.completedAt)} UTC</time></p>
                {item.inspectedAt ? <>
                  <p>{t("inspected")} <time dateTime={item.inspectedAt.toISOString()}>{date(item.inspectedAt)} UTC</time></p>
                  {item.affectedArchives !== null && <p>{t("affected", { count: item.affectedArchives })}</p>}
                  {item.state === "dated" && item.lastExpiryAt ? <p>
                    {t(item.lastExpiryAt.getTime() <= checkedAt ? "pastExpiry" : "expiry")}{" "}
                    <time dateTime={item.lastExpiryAt.toISOString()}>{date(item.lastExpiryAt)} UTC</time>
                  </p> : <p>{t(item.state === "none" ? "none" : "unknown")}</p>}
                </> : <p>{t("unpublished")}</p>}
              </article>
            </li>
          })}
        </ol>}
      {(before || next) && <nav aria-label={t("pages")} className="flex flex-wrap gap-4">
        {before && <Link href={path} className="text-primary underline" prefetch={false}>{t("newest")}</Link>}
        {next && <Link href={path + "?before=" + encodeURIComponent(next)} className="text-primary underline" prefetch={false}>{t("older")}</Link>}
      </nav>}
    </div>
  </WorkspaceShell>
}
